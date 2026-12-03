# Studio Showroom

An interactive product showroom where every piece is a flat picture and every option moves its own part.

I created Studio Showroom to showcase any product in a beautiful way, instead of relying on text and static images. The demo shop, **Halo & Hinge**, sells bags, wallets, necklaces, rings, bracelets and earrings, and its **Runway** room dresses one model in nine looks.

**[Try it live](https://studio-showroom.pages.dev)**

![A saddle bag opening, changing colour and swapping its strap for a chain](docs/media/showroom.gif)

## What it does

- **Parts move, nothing swaps.** Flaps swing open on their hinge, straps grow and re-link from leather into chain, handles lengthen, and shapes flow from one cut into the next.
- **Colour dyes through.** Leather, stone and metal change behind a travelling dye front instead of cutting to a new photo.
- **The set is lit, not painted.** The paper sweep, plinth, shadows, contact shadow and reflection are shaded per pixel, and the whole set takes the colour of the piece on show.
- **Zero 3D models.** Each product is a handful of generated, aligned image plates.

![Wallets, pearls and earrings changing on the plinth](docs/media/collections.gif)

| Desktop | Phone |
| --- | --- |
| ![Desktop layout](docs/media/desktop.jpg) | ![Phone layout](docs/media/phone.jpg) |

## Runway

One model stands on the set in nine looks. She turns through eight views, changes looks with a single turn, strikes Walk, Hip and Editorial poses, and every option moves the garment itself: hems rise, jackets come off, zips close.

- **Wild poses.** Eyelet, Bolt, Gulp and Bubble add poses that reach past the frame, such as Power, Victory, Claws and Kick. They cut in under a camera flash.
- **A second model.** The same four looks have a **Model** choice. Mila wears the look with the same options and the wild poses; her pictures load after the page shows.

- **Same face in every view.** Each turned view carries a sharp close-up head locked to her front face, so she never blurs or drifts while turning.
- **New looks from a designer's photos.** On the local dev and preview servers, **New look** opens a brief page that takes front, back, left and right photos and up to five options. The look waits in the room as "in fitting" until `tools/buildlook.py` builds it. The live site is read only.

## How it works

Every product plate is shot straight on with soft light from the upper left, with all leather and stone in cobalt blue and all metal in polished yellow gold. The shader treats blue as the leather or stone slot and gold as the metal slot, so one plate can take any colour.

Each kind of option has its own rig:

| Option | Rig |
| --- | --- |
| Shape or style (flap cut, stone cut) | Optical-flow morph between two aligned plates, or a wipe |
| Opening (flap, wallet) | Hinged flap mesh with perspective, follow-through and its own cast shadow |
| Strap material and length | Tiling leather or chain strip along a sprung arch |
| Handle or drop length | Exact stretch with a spring |
| Colour | Hue-mask recolour with a noisy dye front |

The product is drawn into an offscreen layer every frame, and the stage shader composites it onto a raymarched plinth and paper sweep, sampling the same layer for the shadow and reflection. Resolution starts low, measures the display's frame interval and steps up until frames start arriving late. WebGL 2 is required.

## Run it

```bash
npm install
npm run dev      # local dev server
npm run build    # production build in dist/
npm test         # Playwright tests, desktop and phone
```

## Project map

| Path | What it holds |
| --- | --- |
| `src/show/catalog.js` | Collections, colour sets, pieces, options, prices and which rig each option uses |
| `src/show/assets.js` | Generated. Every plate, flow map and strip inlined as a data URI |
| `src/show/rigs.js` | One class per kind of motion |
| `src/show/engine.js` | Stage loop, camera springs, piece enter and leave, adaptive resolution |
| `src/show/gl.js` | Shaders: plates, straps and the studio set |
| `src/*.jsx` | Page chrome: collections nav, option card, stage host |
| `tools/showkit.py` | Python asset kit for cutting, aligning and packing new plates |
| `tools/buildlook.py` | One-command Runway look builder: face lock, eight-view turn, sharp heads, poses and option motions |
| `tools/new-look.html`, `tools/inbox.js` | Designer brief page and the local upload inbox behind **New look** |

## Adding a product

1. Generate the plates: a straight-on front view on a transparent background, leather or stone in cobalt blue, metal in yellow gold. For a part that opens, also make the same picture with the moving part painted flat magenta, and one with the part open.
2. Rebuild the editable asset folder from the current build: `cd tools && python showkit.py unpack ../src/show/assets.js` (needs numpy, OpenCV and Pillow).
3. Cut and align the new plates with the kit's functions, then write them back with `python showkit.py inline ../src/show/assets.js`.
4. Add the piece and its options to `src/show/catalog.js`, picking a rig for each option.

## Credits

I built this as part of ClickUp's Brain² Creators Circle. ClickUp provided free AI access and swag for participating.

Shader techniques studied from [gokayfem/glsl-studies](https://github.com/gokayfem/glsl-studies). UI built on [shadcn/ui](https://ui.shadcn.com) and Radix. Fonts: [Epilogue](https://fonts.google.com/specimen/Epilogue) and [DM Sans](https://fonts.google.com/specimen/DM+Sans).

## License

---

## Please contact me first to share or make changes anywhere.
***
This work is licensed under a
[Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License][cc-by-nc-sa].

[![CC BY-NC-SA 4.0][cc-by-nc-sa-image]][cc-by-nc-sa]

[cc-by-nc-sa]: http://creativecommons.org/licenses/by-nc-sa/4.0/
[cc-by-nc-sa-image]: https://licensebuttons.net/l/by-nc-sa/4.0/88x31.png
[cc-by-nc-sa-shield]: https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-lightgrey.svg
***

Feel free to adjust any specifics to better match your extension’s functionality or your preferred contact details!

<a href="https://artistscompany.net/">
  <img src="https://raw.githubusercontent.com/creosB/presentation/main/background.png" alt="Artists Company" width="800">
</a>
