import { createWebGPURenderer as createRenderer } from "../../compiled/presentation/contour.mjs";

export async function createWebGPURenderer(canvas) {
  const renderer = await createRenderer(canvas);
  return {
    resize: renderer.resize,
    render(time, pointer) {
      return renderer.render({
        time,
        pointer,
        viewport: { width: canvas.width, height: canvas.height },
      });
    },
    destroy: renderer.destroy,
  };
}
