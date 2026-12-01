import assert from "node:assert/strict";
import { test } from "node:test";
import { initialSettings, settingsTransition } from "../../src/features/workspace-foundation/settings-state.ts";
import { validName, validRevision, isSettingsResult } from "../../src/features/app-session/settings-model.ts";

test("settings names count Unicode code points and reject blank, control and malformed input", () => {
  for (const value of ["  Huy  ", "😀".repeat(100), "é"]) assert.equal(validName(value), true);
  for (const value of ["", "   ", "a".repeat(101), "😀".repeat(101), "name\n", "a\u007f", "\ud800", null]) assert.equal(validName(value), false);
  for (const revision of [1, 2147483646]) assert.equal(validRevision(revision), true);
  for (const revision of [0, -1, 1.5, 2147483647, Infinity, "1"]) assert.equal(validRevision(revision), false);
});
test("conflict keeps draft and old revision until explicit reapply; reapply does not save", () => {
  const base = { displayName: "Original", revision: 1 };
  let state = settingsTransition(initialSettings(base), { type: "edit", value: "My draft" });
  state = settingsTransition(state, { type: "conflict" });
  state = settingsTransition(state, { type: "latest", value: { displayName: "Other tab", revision: 2 } });
  assert.equal(state.draft, "My draft"); assert.deepEqual(state.base, base); assert.equal(state.phase, "conflict");
  state = settingsTransition(state, { type: "reapply" });
  assert.equal(state.draft, "My draft"); assert.equal(state.base.revision, 2); assert.equal(state.phase, "dirty");
});
test("unknown outcome cannot reuse old revision without a current read and explicit choice", () => {
  let state = settingsTransition(initialSettings({ displayName: "Old", revision: 4 }), { type: "edit", value: "Maybe saved" });
  state = settingsTransition(state, { type: "unknown" });
  assert.equal(settingsTransition(state, { type: "reapply" }), state);
  state = settingsTransition(state, { type: "latest", value: { displayName: "Maybe saved", revision: 5 } });
  assert.equal(state.phase, "unknown");
  state = settingsTransition(state, { type: "discard" });
  assert.deepEqual(state, initialSettings({ displayName: "Maybe saved", revision: 5 }));
});
test("independent workspace denial never changes confirmed profile outcome", () => {
  const profile = settingsTransition(initialSettings({ displayName: "Old", revision: 1 }), { type: "saved", value: { displayName: "Saved profile", revision: 2 } });
  const workspace = settingsTransition(initialSettings({ displayName: "Workspace", revision: 1 }), { type: "denied" });
  assert.equal(workspace.phase, "denied"); assert.equal(profile.phase, "saved"); assert.equal(profile.base.displayName, "Saved profile");
});
test("settings results reject foreign-shaped and private-field projections", () => {
  const profile = { userId: "11111111-1111-4111-8111-111111111111", displayName: "Name", revision: 2 };
  assert.equal(isSettingsResult({ profile }, "profile"), true);
  assert.equal(isSettingsResult({ profile: { ...profile, phoneNumber: "+15555555555" } }, "profile"), false);
  assert.equal(isSettingsResult({ profile }, "workspace"), false);
  assert.equal(isSettingsResult({ profile: { ...profile, revision: 0 } }, "profile"), false);
});
