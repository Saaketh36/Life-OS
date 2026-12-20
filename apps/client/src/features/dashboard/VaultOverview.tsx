import { useCallback, useRef, useState } from "react";
import { Link, useFocusEffect } from "expo-router";
import { StyleSheet, View } from "react-native";
import { ActionButton, AppText, Card } from "@/shared/components/Primitives";
import { colors, space } from "@/shared/theme/tokens";
import { loadVaultStatus } from "./dashboardRepository";
import type { VaultStatus } from "./vaultStatus";

type Check = "idle" | "loading" | "failed" | VaultStatus;

export function VaultOverview() {
  const [result, setResult] = useState<Check>("idle");
  const generation = useRef(0);
  useFocusEffect(useCallback(() => {
    setResult("idle");
    return () => { generation.current++; };
  }, []));

  async function check() {
    if (result === "loading") return;
    const id = ++generation.current;
    setResult("loading");
    try {
      const status = await loadVaultStatus();
      if (generation.current === id) setResult(status);
    } catch {
      if (generation.current === id) setResult("failed");
    }
  }

  return <Card>
    <View style={styles.row}>
      <AppText accessibilityRole="header" style={styles.heading}>Digital Vault</AppText>
      <Link href="/vault" style={styles.link}>Open Vault</Link>
    </View>
    {typeof result === "object" && (
      <AppText accessibilityLiveRegion="polite">
        {result.configured ? result.summary : "Vault setup hasn’t been completed."}
      </AppText>
    )}
    {result === "failed" &&
      <AppText accessibilityRole="alert" style={styles.warning}>Couldn’t verify Vault status. Check your connection.</AppText>}
    <AppText style={styles.hint}>Unlock Vault to review expiry and renewal dates.</AppText>
    <ActionButton secondary disabled={result === "loading"}
      label={result === "loading" ? "Checking…" : result === "failed" ? "Retry Vault status" : "Check Vault storage"}
      onPress={() => void check()} />
  </Card>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", columnGap: space.sm },
  heading: { color: colors.text, fontWeight: "700", fontSize: 18, lineHeight: 26 },
  link: { color: colors.softViolet, fontWeight: "600", fontSize: 15, lineHeight: 22, paddingVertical: 13, paddingHorizontal: 6 },
  hint: { color: colors.secondaryText },
  warning: { color: colors.warning },
});
