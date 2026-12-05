import { useEffect } from "react";
import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import type { WorkspaceView } from "../types";

interface AndroidBackButtonOptions {
  selectedId: string | null;
  workspaceView: WorkspaceView;
  imagePreviewOpen: boolean;
  nameEditorOpen: boolean;
  lostDialogOpen: boolean;
  adminOpen: boolean;
  menuOpen: boolean;
  closeImagePreview: () => void;
  closeNameEditor: () => void;
  closeLostDialog: () => void;
  closeAdmin: () => void;
  closeMenu: () => void;
  navigateToInbox: () => void;
  goBack: () => void;
}

export function useAndroidBackButton(options: AndroidBackButtonOptions) {
  const {
    selectedId,
    workspaceView,
    imagePreviewOpen,
    nameEditorOpen,
    lostDialogOpen,
    adminOpen,
    menuOpen,
    closeImagePreview,
    closeNameEditor,
    closeLostDialog,
    closeAdmin,
    closeMenu,
    navigateToInbox,
    goBack,
  } = options;
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android")
      return;
    let active = true;
    let removeListener: (() => void) | undefined;
    void CapacitorApp.addListener("backButton", ({ canGoBack }) => {
      if (imagePreviewOpen) {
        closeImagePreview();
        return;
      }
      if (nameEditorOpen) {
        closeNameEditor();
        return;
      }
      if (lostDialogOpen) {
        closeLostDialog();
        return;
      }
      if (adminOpen) {
        closeAdmin();
        return;
      }
      if (menuOpen) {
        closeMenu();
        return;
      }
      if (selectedId || workspaceView !== "inbox") {
        navigateToInbox();
        return;
      }
      if (canGoBack) goBack();
      else void CapacitorApp.exitApp();
    }).then((listener) => {
      if (active)
        removeListener = () => {
          void listener.remove();
        };
      else void listener.remove();
    });
    return () => {
      active = false;
      removeListener?.();
    };
  }, [
    selectedId,
    workspaceView,
    imagePreviewOpen,
    nameEditorOpen,
    lostDialogOpen,
    adminOpen,
    menuOpen,
    closeImagePreview,
    closeNameEditor,
    closeLostDialog,
    closeAdmin,
    closeMenu,
    navigateToInbox,
    goBack,
  ]);
}
