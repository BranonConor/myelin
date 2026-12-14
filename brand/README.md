# Myelin brand exploration

This directory contains the selected original logo direction for Myelin. The visual
system translates the biological idea of insulation around a signal into an
abstract capital `M`; it is not a medical illustration and does not reproduce
the user's anatomical reference.

## Recommended direction: Layered Channel

`Layered Channel` uses one continuous M-shaped route repeated at progressively
larger widths inside a rounded square:

- the Ink square is the stable, deterministic product boundary;
- alternating graphite, silver, Paper, and Ink contours fill every region of
  the tile, including the spaces above and below the central M;
- the narrow central route is the protected signal path.

It is the strongest direction because the M silhouette reads before the
metaphor, the construction remains legible at interface sizes, and the same
geometry converts cleanly to one color. Its continuous path also suggests fast
signal conduction without relying on motion effects or a generic AI sparkle.

## Selected concept

Layered Channel was selected from the initial exploration and refined into a
rounded square contour tile. The M layers grow outward until they fill the
entire container, making the negative space above and below the letter part of
the sheath system. Generous round caps and joins keep the dense construction
approachable. The nested channel remains visible without making the mark feel
diagrammatic.

## Experimental rendering: Obsidian Glass

[`assets/myelin-icon-glass.svg`](assets/myelin-icon-glass.svg) preserves the
same contour geometry while exploring a more luxurious AI-product expression:
smoked glass, evenly spaced alternating solid black and white layers, a solid
black inner band, specular highlights, and depth. The layer widths descend in
equal steps, and no reflection or blur crosses the contour stack. Subtle
iridescence is reserved for the edge reflections. A two-stage reflective bevel
gives the rounded tile a polished glass edge. The experiment is still entirely
vector and contains no embedded raster data.

Use the glass rendering only where gradients and SVG filters are reliable, such
as product launch pages, app-store artwork, or high-resolution splash screens.
The monochrome contour tile remains the required flat fallback and the preferred
asset for favicons, documentation, source repositories, and small interface
sizes. A high-resolution matching source is available at
[`assets/myelin-app-icon-glass.svg`](assets/myelin-app-icon-glass.svg).

### Liquid Crystal experiment

[`assets/myelin-icon-liquid-crystal.svg`](assets/myelin-icon-liquid-crystal.svg)
copies the Obsidian Glass geometry and pushes the material treatment further:
a more convex lens, deeper edge refraction, soft amorphous specular highlights,
internal blue-violet/cyan caustics, a soft lower light pool, and a thicker
jewelry-like reflective rim. Every shader, glow, and highlight is clipped to
the same rounded-square mask, and the asset intentionally has no external SVG
shadow or filter region. The black and white contour spacing remains unchanged
beneath the glass effects, so the experiment stays recognizably part of the
same system.

Use Liquid Crystal only at high visual prominence and 32px or larger. A matching
high-resolution source is available at
[`assets/myelin-app-icon-liquid-crystal.svg`](assets/myelin-app-icon-liquid-crystal.svg).

### Black Diamond experiment

[`assets/myelin-icon-black-diamond.svg`](assets/myelin-icon-black-diamond.svg)
is a direct monochrome copy of Liquid Crystal. It preserves the convex lens,
amorphous highlights, refraction, caustics, and polished rim while replacing
every blue-violet/cyan value with neutral black, white, or silver. This is the
most luxurious rendering that still reproduces without hue.

Its highlights are intentionally stronger than Liquid Crystal, and a subtle
noise-displacement filter bends the reflective rim so edge light feels refracted
through imperfect glass rather than drawn along a mathematically clean border.

A matching high-resolution source is available at
[`assets/myelin-app-icon-black-diamond.svg`](assets/myelin-app-icon-black-diamond.svg).

## Palette

| Role | Value | Use |
| --- | --- | --- |
| Ink | `#08080A` | Darkest contour, text, app-icon field |
| Graphite | `#222226` | Primary dark structural layer |
| Steel | `#55555D` | Mid-tone channel detail |
| Silver | `#A7A7AF` | Light structural layer |
| Paper | `#F5F5F2` | Bright contour and light background |

The monochrome palette shifts the metaphor away from anatomy and toward a
precise, contemporary software product. Layer distinction comes from value and
geometry rather than hue.

For accessible interfaces, use Ink on Paper (approximately 18.3:1 contrast) or
Paper on Ink. Graphite on Paper is also suitable for normal text. Steel is best
reserved for large text, borders, and graphics. Never rely on layer value alone
to convey state.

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
the icon on a low-contrast gray field.

At 16px, use the favicon asset: it reduces the contour count while preserving
the nested rhythm. At 24px, the standard icon is acceptable. At 32px and above,
the full contour field reads clearly.

## Preview

From the repository root:

```bash
node scripts/serve-static.mjs brand 4174
```

Then open <http://localhost:4174/gallery.html>. Opening `brand/gallery.html`
directly in a browser also works.

The gallery shows the selected direction on light and dark backgrounds, at 16,
24, 32, and 128 pixels, in strict black and white, and beside the `Myelin`
name.

## Assets

```text
brand/
  assets/
    app-icon.svg
    favicon.svg
    myelin-app-icon-black-diamond.svg
    myelin-app-icon-glass.svg
    myelin-app-icon-liquid-crystal.svg
    myelin-icon.svg
    myelin-icon-black-diamond.svg
    myelin-icon-black.svg
    myelin-icon-glass.svg
    myelin-icon-liquid-crystal.svg
    myelin-icon-white.svg
    myelin-lockup.svg
  concepts/
    01-layered-channel.svg
  gallery.html
```

This exploration does not make or imply any claim about trademark
availability. The repository README is intentionally unchanged until the
maintainer selects a direction.
