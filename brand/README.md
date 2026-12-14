# Myelin brand exploration

This directory contains the selected original logo direction for Myelin. The visual
system translates the biological idea of insulation around a signal into an
abstract capital `M`; it is not a medical illustration and does not reproduce
the user's anatomical reference.

## Recommended direction: Layered Channel

`Layered Channel` uses one continuous M-shaped route nested inside a rounded
square:

- the Ink square is the stable, deterministic product boundary;
- progressively wider violet paths fill the tile as structured sheath layers;
- the warm central trace is agentic intent moving through that channel.

It is the strongest direction because the M silhouette reads before the
metaphor, the construction remains legible at interface sizes, and the same
geometry converts cleanly to one color. Its continuous path also suggests fast
signal conduction without relying on motion effects or a generic AI sparkle.

## Selected concept

Layered Channel was selected from the initial exploration and refined into a
rounded square tile. The M layers grow outward until they visually fill the
container, making the outermost sheath and product surface the same shape.
Generous round caps and joins keep the dense construction approachable. The
nested channel and signal remain visible without making the mark feel
diagrammatic.

## Palette

| Role | Value | Use |
| --- | --- | --- |
| Ink | `#211B35` | Dark backgrounds, text, app-icon field |
| Sheath | `#382B73` | Primary outer layer |
| Channel | `#7559C7` | Secondary structural layer |
| Layer | `#B6A8E5` | Light layer on dark fields |
| Signal | `#F2A65A` | Signal trace and restrained accent |
| Paper | `#F7F3E8` | Warm light background |

The palette references neural conduction through the contrast of cool,
protective layers and a warm signal, while remaining distinct from literal
anatomical coloring.

For accessible interfaces, use Ink on Paper (approximately 14.9:1 contrast) or
Paper on Ink. Sheath on Paper is also suitable for normal text (approximately
10.8:1). Channel on Paper passes WCAG AA for normal text (approximately 4.7:1),
but is best reserved for large text and graphics. Signal is an accent, not a
text color on Paper; pair it with Ink when meaning must be communicated. Never
rely on layer color alone to convey state.

## Usage

- Prefer [`assets/myelin-icon.svg`](assets/myelin-icon.svg) at 24px and larger.
- Use [`assets/favicon.svg`](assets/favicon.svg) for 16-32px browser contexts.
- Use the black or white assets when color reproduction is unavailable.
- Use [`assets/myelin-lockup.svg`](assets/myelin-lockup.svg) when the product
  name must travel with the mark. Its word treatment intentionally uses a
  system-font stack rather than introducing a font dependency.
- Use [`assets/app-icon.svg`](assets/app-icon.svg) as the scalable source for
  app-store or launcher exports.

Keep clear space around the tile equal to at least one eighth of its width. Do
not compress, rotate, outline, recolor individual layers, add effects, or place
the full-color icon on a low-contrast violet field.

At 16px, use the favicon asset: it reduces the mark to two visible layers and a
dark field. At 24px, the standard icon is acceptable. At 32px and above, all
three paths read clearly.

## Preview

From the repository root:

```bash
node scripts/serve-static.mjs brand 4174
```

Then open <http://localhost:4174/gallery.html>. Opening `brand/gallery.html`
directly in a browser also works.

The gallery compares every concept on light and dark backgrounds, at 16, 24,
32, and 128 pixels, in simulated monochrome, and beside the `Myelin` name.

## Assets

```text
brand/
  assets/
    app-icon.svg
    favicon.svg
    myelin-icon.svg
    myelin-icon-black.svg
    myelin-icon-white.svg
    myelin-lockup.svg
  concepts/
    01-layered-channel.svg
  gallery.html
```

This exploration does not make or imply any claim about trademark
availability. The repository README is intentionally unchanged until the
maintainer selects a direction.
