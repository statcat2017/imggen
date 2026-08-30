import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { createPreviewRenderer, RenderController, resolveExportDimensions } from "@/rendering";
import { encodeBitmapToBlob, triggerDownload } from "@/services/exportService";
import { generateExportFilename } from "@/services/filename";
import { useExportStore } from "@/store/exportStore";
import { useFilterStore } from "@/store/filterStore";
import { useImageStore } from "@/store/imageStore";
import type { ExportSettings } from "@/types";

export type RenderStatus = "idle" | "rendering" | "exporting";

export function useRenderController(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  getViewTransform: () => { zoom: number; panX: number; panY: number },
) {
  const source = useImageStore((s) => s.source);
  const settings = useFilterStore((s) => s.settings);
  const controllerRef = useRef<RenderController | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const renderTokenRef = useRef(0);
  const isExportingRef = useRef(false);
  const [renderStatus, setRenderStatus] = useState<RenderStatus>("idle");
  const [cacheVersion, bumpCacheVersion] = useReducer((version: number) => version + 1, 0);

  useEffect(() => {
    const controller = new RenderController(createPreviewRenderer());
    controllerRef.current = controller;

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      controller.destroy();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    useExportStore.getState().setStatus(renderStatus === "exporting" ? "exporting" : "idle");
  }, [renderStatus]);

  const scheduleRender = useCallback(() => {
    if (isExportingRef.current) return;
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
    }
    const token = ++renderTokenRef.current;
    rafIdRef.current = requestAnimationFrame(async () => {
      rafIdRef.current = null;
      const canvas = canvasRef.current;
      const currentSource = useImageStore.getState().source;
      const currentSettings = useFilterStore.getState().settings;
      const controller = controllerRef.current;
      if (!canvas || !currentSource || !currentSettings || !controller) return;
      const { zoom, panX, panY } = getViewTransform();
      setRenderStatus("rendering");
      try {
        await controller.renderPreview(
          currentSource.bitmap,
          canvas,
          zoom,
          panX,
          panY,
          currentSettings,
          currentSource.id,
        );
        if (token === renderTokenRef.current) {
          bumpCacheVersion();
        }
      } catch (err) {
        console.error("[useRenderController] preview render failed:", err);
      } finally {
        if (token === renderTokenRef.current) {
          setRenderStatus("idle");
        }
      }
    });
  }, [canvasRef, getViewTransform]);

  const exportImage = useCallback(
    async (exportSettings: ExportSettings) => {
      const currentSource = useImageStore.getState().source;
      const currentSettings = useFilterStore.getState().settings;
      const controller = controllerRef.current;
      if (!currentSource || !currentSettings || !controller) return;

      ++renderTokenRef.current;
      isExportingRef.current = true;
      setRenderStatus("exporting");
      useExportStore.getState().setError(null);

      try {
        const { width, height, capped } = resolveExportDimensions(
          currentSource.width,
          currentSource.height,
          exportSettings.resolution,
          exportSettings.customWidth,
          exportSettings.customHeight,
          false,
        );

        const bitmap = await controller.renderExport(
          currentSource.bitmap,
          currentSettings,
          width,
          height,
        );

        const blob = await encodeBitmapToBlob(bitmap, exportSettings);
        triggerDownload(
          blob,
          generateExportFilename(currentSource.fileName, exportSettings.format),
        );

        if (capped) {
          useExportStore.getState().setError("Export capped at 4096px on the longest side");
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Export failed";
        useExportStore.getState().setError(message);
      } finally {
        isExportingRef.current = false;
        setRenderStatus("idle");
        scheduleRender();
      }
    },
    [scheduleRender],
  );

  useEffect(() => {
    useExportStore.getState().setExportImage(source && settings ? exportImage : null);
  }, [source, settings, exportImage]);

  useEffect(() => {
    if (source && settings) {
      scheduleRender();
    }
  }, [source, settings, scheduleRender]);

  const getCachedBitmap = useCallback(() => {
    return controllerRef.current?.getCachedBitmap() ?? null;
  }, []);

  return { scheduleRender, renderStatus, exportImage, getCachedBitmap, cacheVersion };
}
