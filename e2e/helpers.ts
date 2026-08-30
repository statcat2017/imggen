import { expect, type Page } from "@playwright/test";

export const TEST_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABQAAAAUCAYAAACNiR0NAAAAHklEQVR4nGNoaGj4T03MMGrgqIGjBo4aOGrgSDUQALQW5p4L27I0AAAAAElFTkSuQmCC";

export async function expectPreviewToRender(page: Page): Promise<void> {
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();

  await expect
    .poll(
      async () =>
        canvas.evaluate((element) => {
          const canvasElement = element as HTMLCanvasElement;
          const ctx = canvasElement.getContext("2d");
          if (!ctx || canvasElement.width === 0 || canvasElement.height === 0) return 0;

          const { width, height } = canvasElement;
          const { data } = ctx.getImageData(0, 0, width, height);
          const rows = 24;
          const cols = 24;
          let processedSamples = 0;

          for (let row = 0; row < rows; row++) {
            const y = Math.min(height - 1, Math.round((row / (rows - 1)) * (height - 1)));

            for (let col = 0; col < cols; col++) {
              const x = Math.min(width - 1, Math.round((col / (cols - 1)) * (width - 1)));
              const offset = (y * width + x) * 4;
              const r = data[offset];
              const g = data[offset + 1];
              const b = data[offset + 2];
              const a = data[offset + 3];
              const isCheckerboardPixel =
                (r === 30 && g === 30 && b === 46) || (r === 49 && g === 50 && b === 68);

              if (a > 0 && !isCheckerboardPixel && r === 153 && g === 153 && b === 153) {
                processedSamples++;
              }
            }
          }

          return processedSamples;
        }),
      { timeout: 5000 },
    )
    .toBeGreaterThan(40);
}

export async function uploadImage(page: Page): Promise<void> {
  const webglErrors: string[] = [];
  const onConsole = (message: import("@playwright/test").ConsoleMessage) => {
    if (
      /useProgram: attempt to use a deleted object|no valid shader program|Uniform size does not match|GL_INVALID_OPERATION/i.test(
        message.text(),
      )
    ) {
      webglErrors.push(message.text());
    }
  };
  page.on("console", onConsole);

  const fileChooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload" }).click();
  await (await fileChooser).setFiles({
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from(TEST_PNG.split(",")[1], "base64"),
  });
  await expect(page.getByText("test.png")).toBeVisible({ timeout: 5000 });
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();
  expect(await canvas.evaluate((el) => el.clientWidth)).toBeGreaterThan(0);
  await expect.poll(async () => canvas.evaluate((el) => el.width)).toBeGreaterThan(0);
  await expect.poll(async () => canvas.evaluate((el) => el.height)).toBeGreaterThan(0);
  await expectPreviewToRender(page);
  expect(webglErrors).toEqual([]);
  page.off("console", onConsole);
}
