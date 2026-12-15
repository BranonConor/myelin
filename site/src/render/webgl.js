import { createWebGLRenderer as createRenderer } from "../../compiled/presentation/contour.mjs";

export function createWebGLRenderer(canvas) {
  const renderer = createRenderer(canvas);
  return {
    resize(width, height) {
      return renderer.resize({ width, height });
    },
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
