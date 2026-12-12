import test from "node:test";
import assert from "node:assert/strict";
import { withRequestDeadline } from "../src/shared/utils/withRequestDeadline.ts";

test("times out a delayed finance request with a retryable message", async () => {
  const delayed = new Promise((resolve) => setTimeout(() => resolve({ data: [] }), 30));
  await assert.rejects(
    withRequestDeadline(delayed, 5, "Finance timed out. Retry.", "Finance failed. Retry."),
    /Finance timed out/,
  );
});

test("maps rejected requests without exposing backend details", async () => {
  await assert.rejects(
    withRequestDeadline(Promise.reject(new Error("sensitive response")), 50, "Timed out.", "Finance failed. Retry."),
    (error) => error.message === "Finance failed. Retry.",
  );
});
