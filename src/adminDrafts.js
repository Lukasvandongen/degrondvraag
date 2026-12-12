import { getAuth } from "firebase/auth";
import { app } from "./publication";

// Keep an unfinished manuscript across SPA navigation, only for this sign-in.
const editorDrafts = new WeakMap();

function warnBeforeUnload(event) {
  event.preventDefault();
  event.returnValue = true;
}

function confirmDiscard(language) {
  return window.confirm(
    language === "nl"
      ? "Je hebt nog niet opgeslagen. Wil je je wijzigingen weggooien?"
      : "Discard your unsaved changes?",
  );
}

function clearEditorDraft(user) {
  editorDrafts.delete(user);
  window.removeEventListener("beforeunload", warnBeforeUnload);
}

function confirmAdminSignOut(language) {
  const user = getAuth(app).currentUser;
  if (editorDrafts.has(user) && !confirmDiscard(language)) return false;
  clearEditorDraft(user);
  return true;
}

export {
  editorDrafts,
  warnBeforeUnload,
  confirmDiscard,
  clearEditorDraft,
  confirmAdminSignOut,
};
