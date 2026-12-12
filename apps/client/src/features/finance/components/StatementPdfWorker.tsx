import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Platform, StyleSheet, View, type ViewStyle } from "react-native";
import * as Crypto from "expo-crypto";
import WebView, { type WebViewMessageEvent } from "react-native-webview";
import { statementPdfWorkerHtml } from "../data/statementPdfWorkerAssets.generated";
import type { XlsxSheetExtraction } from "../domain/statementImport";

export type StatementPdfItem = { text: string; x: number; y: number; end: boolean };
export type StatementPdfPage = { page: number; items: StatementPdfItem[] };
export type StatementPdfWorkerHandle = {
  parse(bytes: Uint8Array): Promise<StatementPdfPage[]>;
  parseXlsx(bytes: Uint8Array, sheetIndex: number): Promise<XlsxSheetExtraction>;
};

type PendingJob = { format: "pdf" | "xlsx"; sheetIndex: number; resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> };

const MAX_PDF_BYTES = 1024 * 1024;
const MAX_XLSX_BYTES = 2 * 1024 * 1024;
const MAX_RESULT_BYTES = 350 * 1024;
const MAX_XLSX_RESULT_BYTES = 1_500_000;
type NativeWebViewHandle = { injectJavaScript(script: string): void };
type NativeWebViewProps = {
  ref?: React.Ref<NativeWebViewHandle>;
  source: { html: string; baseUrl: string };
  originWhitelist: string[];
  onMessage(event: WebViewMessageEvent): void;
  onError(): void;
  onShouldStartLoadWithRequest(request: { url: string }): boolean;
  javaScriptEnabled: boolean;
  domStorageEnabled: boolean;
  allowFileAccess: boolean;
  allowFileAccessFromFileURLs: boolean;
  allowUniversalAccessFromFileURLs: boolean;
  sharedCookiesEnabled: boolean;
  thirdPartyCookiesEnabled: boolean;
  mixedContentMode: "never";
  cacheEnabled: boolean;
  setSupportMultipleWindows: boolean;
};
const NativeParserView = WebView as unknown as React.ComponentType<NativeWebViewProps>;

const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return globalThis.btoa(binary);
};

function validatePages(value: unknown): StatementPdfPage[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) throw new Error("PDF result is invalid.");
  let textBytes = 0;
  return value.map((page, index) => {
    if (!page || typeof page !== "object" || page.page !== index + 1 || !Array.isArray(page.items) || page.items.length > 10_000) {
      throw new Error("PDF result is invalid.");
    }
    const items = page.items.map((item: unknown) => {
      if (!item || typeof item !== "object") throw new Error("PDF result is invalid.");
      const row = item as Record<string, unknown>;
      if (typeof row.text !== "string" || row.text.length > 1024 || typeof row.x !== "number" || !Number.isFinite(row.x)
        || typeof row.y !== "number" || !Number.isFinite(row.y) || typeof row.end !== "boolean") throw new Error("PDF result is invalid.");
      textBytes += new TextEncoder().encode(row.text).length;
      if (textBytes > 256 * 1024) throw new Error("PDF text exceeds the supported size limit.");
      return { text: row.text, x: row.x, y: row.y, end: row.end };
    });
    return { page: page.page as number, items };
  });
}

function validateXlsx(value: unknown): XlsxSheetExtraction {
  if (!value || typeof value !== "object") throw new Error("XLSX result is invalid.");
  const result = value as Record<string, unknown>;
  if (!Array.isArray(result.sheetNames) || result.sheetNames.length < 1 || result.sheetNames.length > 5
    || result.sheetNames.some(name => typeof name !== "string" || !name || name.length > 128)
    || typeof result.date1904 !== "boolean" || !Array.isArray(result.rows) || result.rows.length < 1 || result.rows.length > 300) {
    throw new Error("XLSX result is invalid.");
  }
  let cells = 0;
  const rows = result.rows.map((row: unknown) => {
    if (!Array.isArray(row) || row.length > 32) throw new Error("XLSX worksheet exceeds the supported size.");
    cells += row.length;
    if (cells > 20_000) throw new Error("XLSX worksheet exceeds the supported size.");
    return row.map((cell: unknown) => {
      if (!cell || typeof cell !== "object") throw new Error("XLSX result is invalid.");
      const item = cell as Record<string, unknown>;
      if (typeof item.address !== "string" || !/^[A-Z]{1,3}[1-9]\d*$/.test(item.address)
        || typeof item.type !== "string" || item.type.length > 1 || typeof item.value !== "string" || item.value.length > 8192) {
        throw new Error("XLSX result is invalid.");
      }
      return { address: item.address, type: item.type, value: item.value };
    });
  });
  return { sheetNames: result.sheetNames as string[], date1904: result.date1904, rows };
}

export const StatementPdfWorker = forwardRef<StatementPdfWorkerHandle>(function StatementPdfWorker(_props, ref) {
  const [hostGeneration, setHostGeneration] = useState(0);
  const webView = useRef<NativeWebViewHandle>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const pending = useRef<{ id: string; bytes: Uint8Array; job: PendingJob } | null>(null);

  const transmit = useCallback(() => {
    const current = pending.current;
    if (!ready.current || !current) return;
    if (Platform.OS === "web") {
      const buffer = current.bytes.slice().buffer;
      iframe.current?.contentWindow?.postMessage({ type: "parse", id: current.id, format: current.job.format,
        sheetIndex: current.job.sheetIndex, bytes: buffer }, "*", [buffer]);
    } else {
      const payload = { type: "parse", id: current.id, bytes: bytesToBase64(current.bytes) };
      webView.current?.injectJavaScript(`window.parseStatementFile(${JSON.stringify(current.id)},${JSON.stringify(current.job.format)},${JSON.stringify(payload.bytes)},${current.job.sheetIndex});true;`);
    }
    current.bytes = new Uint8Array(0);
  }, []);

  const settle = useCallback((message: unknown) => {
    if (!message || typeof message !== "object") return;
    const result = message as Record<string, unknown>;
    if (result.type === "ready") {
      ready.current = true;
      transmit();
      return;
    }
    const current = pending.current;
    if (!current || result.id !== current.id) return;
    clearTimeout(current.job.timer);
    pending.current = null;
    if (result.type === "error") current.job.reject(new Error(`${current.job.format.toUpperCase()} is outside the supported statement profile.`));
    else if (result.type === "result" && current.job.format === "pdf") {
      try {
        const pages = validatePages(result.pages);
        if (JSON.stringify(result.pages).length > MAX_RESULT_BYTES) throw new Error("PDF extraction exceeds the supported result size.");
        current.job.resolve(pages);
      } catch (error) { current.job.reject(error instanceof Error ? error : new Error("PDF result is invalid.")); }
    } else if (result.type === "result" && current.job.format === "xlsx") {
      try {
        const extraction = validateXlsx({ sheetNames: result.sheetNames, date1904: result.date1904, rows: result.rows });
        if (JSON.stringify(extraction).length > MAX_XLSX_RESULT_BYTES) throw new Error("XLSX extraction exceeds the supported result size.");
        current.job.resolve(extraction);
      } catch (error) { current.job.reject(error instanceof Error ? error : new Error("XLSX result is invalid.")); }
    } else current.job.reject(new Error(`${current.job.format.toUpperCase()} extraction returned an invalid response.`));
  }, [transmit]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const receive = (event: MessageEvent) => {
      if (event.source !== iframe.current?.contentWindow || event.origin !== "null") return;
      settle(event.data);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [settle]);

  useEffect(() => () => {
    if (pending.current) {
      clearTimeout(pending.current.job.timer);
      pending.current.job.reject(new Error("PDF extraction was canceled."));
      pending.current = null;
    }
  }, []);

  useImperativeHandle(ref, () => ({
    parse(bytes) { return start("pdf", bytes, 0) as Promise<StatementPdfPage[]>; },
    parseXlsx(bytes, sheetIndex) { return start("xlsx", bytes, sheetIndex) as Promise<XlsxSheetExtraction>; },
  }), [transmit]);

  function start(format: "pdf" | "xlsx", bytes: Uint8Array, sheetIndex: number): Promise<unknown> {
      const maximum = format === "pdf" ? MAX_PDF_BYTES : MAX_XLSX_BYTES;
      if (bytes.byteLength < 1 || bytes.byteLength > maximum) return Promise.reject(new Error(`${format.toUpperCase()} exceeds the supported file size limit.`));
      if (pending.current) return Promise.reject(new Error("PDF extraction is already in progress."));
      if (format === "xlsx" && (!Number.isInteger(sheetIndex) || sheetIndex < 1 || sheetIndex > 5)) return Promise.reject(new Error("Choose one supported worksheet."));
      const id = Crypto.randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (pending.current?.id !== id) return;
          pending.current = null;
          ready.current = false;
          setHostGeneration(value => value + 1);
          reject(new Error(`${format.toUpperCase()} extraction timed out. Try again or choose another supported file.`));
        }, 10_000);
        pending.current = { id, bytes: bytes.slice(), job: { format, sheetIndex, resolve, reject, timer } };
        transmit();
      });
  }

  const onNativeMessage = useCallback((event: WebViewMessageEvent) => {
    if (event.nativeEvent.data.length > MAX_XLSX_RESULT_BYTES) {
      settle({ type: "error", id: pending.current?.id });
      return;
    }
    try { settle(JSON.parse(event.nativeEvent.data)); }
    catch { settle({ type: "error", id: pending.current?.id }); }
  }, [settle]);

  if (Platform.OS === "web") {
    return <iframe key={hostGeneration} ref={iframe} title="Local statement parser" sandbox="allow-scripts" srcDoc={statementPdfWorkerHtml}
      style={{ position: "absolute", width: 1, height: 1, opacity: 0, left: -2, top: -2, border: 0 }} /> as never;
  }

  return <View pointerEvents="none" style={styles.nativeFrame}>
    <NativeParserView key={hostGeneration} ref={webView} source={{ html: statementPdfWorkerHtml, baseUrl: "https://appassets.androidplatform.net/" }}
      originWhitelist={["https://appassets.androidplatform.net"]} onMessage={onNativeMessage}
      javaScriptEnabled domStorageEnabled={false} allowFileAccess={false} allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false} sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
      mixedContentMode="never" cacheEnabled={false} setSupportMultipleWindows={false}
      onShouldStartLoadWithRequest={request => request.url === "https://appassets.androidplatform.net/"}
      onError={() => settle({ type: "error", id: pending.current?.id })} />
  </View>;
});

const styles = StyleSheet.create({
  nativeFrame: { position: "absolute", width: 1, height: 1, opacity: 0, left: -2, top: -2 } as ViewStyle,
});
