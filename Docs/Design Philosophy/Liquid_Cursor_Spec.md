# Liquid cursor reveal: design specification

Purpose: replace the current Bitmoji-to-photo reveal with a liquid blob mask in the style of landonorris.com. Scope is the hero portrait only (Bitmoji on top, your photo underneath).

---

## 0. What I could and could not verify

| Verified from public sources                                                                                                                                                                                | Not verified                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| The site was built by OFF+BRAND with WebGL, Rive and Webflow                                                                                                                                                | The site's actual shader code. It is minified WebGL and I could not read it                                                     |
| The agency describes "reactive, blob-like overlays" that animate across the hero image as the cursor moves                                                                                                  | Exact timings, radii and easing of the live effect. I could not watch it run                                                    |
| A community recreation on the three.js forum says the reveal result texture is applied to the material, with UV coordinates computed in **screen space**                                                    | The recreation's source (the CodePen blocked my request). The forum poster calls it "imperfect" and "not the ultimate solution" |
| A forum reply suggests the effect is a **fluid-style mask**: wherever the fluid is, the underlying image shows                                                                                              | Whether the original uses a true fluid simulation or a metaball-style trail                                                     |
| A YouTube remake describes the original as having a "WebGL portrait" and a "fluid mask"                                                                                                                     |                                                                                                                                 |
| A commercial clone (Framer "Liquid Mask Cursor") lists the features of this effect family: second image shown through a glassy refracting edge, tapered trail, blob fades when idle, and 16 tuning controls |                                                                                                                                 |

So this is a **reverse-engineered design spec of the effect family**, not Lando's code. Every numeric value below is a **starting point to tune by eye**, not a measured copy. Do not copy their assets or code; the technique is general.

One difference works in your favour: the original applies the reveal to a 3D helmet. Yours is two flat images, so a 2D screen-space mask is enough.

---

## 1. What "good" looks like (the target feel)

1. **It behaves like liquid, not like a hole.** The shape merges, stretches in the direction of travel, and settles round when you stop.
2. **It has memory.** Move the cursor and a tapered trail follows, thick near the cursor and thinning to nothing behind it.
3. **The edge reads as glass.** Inside the rim, the photo bends slightly, with a hint of colour fringing. The edge is soft but defined, never a hard circle.
4. **It is calm when you are.** Stop moving and the blob drifts, shrinks and dissolves. Leave and it is gone in about a second. Nothing is left running.
5. **It never fights the content.** Text and buttons sit on top and stay readable.

---

## 2. Why the current version feels bad

Findings from `LiquidFaceReveal.tsx` in your zip. Format: Before, After, Why.

| Before                                                                       | After                                                                         | Why                                                                                                   |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| One radial gradient drawn at the cursor each frame, then `clearRect`         | A persistent mask buffer that fades slowly and receives new blobs             | Clearing every frame deletes the history, so there is no trail and no liquid                          |
| No merging of shapes                                                         | Additive blobs, then blur and a smoothstep threshold                          | The threshold is what makes separate blobs fuse into one liquid body (the metaball trick)             |
| Position follows with a fixed `0.18` lerp per frame                          | Time-based smoothing: `p += (target - p) * (1 - exp(-dt / tau))`              | A per-frame lerp runs at half speed on a 60 Hz screen compared with 120 Hz                            |
| Blob radius is always 80                                                     | Radius grows with cursor speed (60 to 110 px)                                 | A fixed radius looks like a spotlight. Speed-driven size is what gives a squash and stretch feel      |
| `setTimeout(800)` then `active = false`                                      | The mask fades continuously and the effect disappears as a result of the fade | The timer causes a visible pop                                                                        |
| `mix-blend-destination-out` on the canvas                                    | A composite shader (or canvas `destination-out`)                              | `destination-out` is a canvas compositing mode, not a CSS `mix-blend-mode`, so the browser ignored it |
| Canvas sized once at `rect * 1.5`, no resize handling, no device pixel ratio | Sized from `ResizeObserver` and `devicePixelRatio` capped at 2                | Blurry on retina and stretched after a resize or rotation                                             |
| `requestAnimationFrame` loop runs forever                                    | Loop sleeps when the mask is empty and wakes on the next pointer move         | Wastes battery and fails the "nothing runs when idle" rule                                            |
| Bitmoji path guessed from four URLs, including `/src/assets/...`             | Import the image in code                                                      | The dev path does not exist in production                                                             |
| No touch, keyboard or reduced-motion behaviour beyond a toggle               | Defined in section 7                                                          | HIG: nothing essential may depend on hover                                                            |

---

## 3. Visual anatomy

Three layers, back to front.

| Layer                 | Content                   | Behaviour                                                  |
| --------------------- | ------------------------- | ---------------------------------------------------------- |
| Reveal layer (bottom) | Your photo                | Always rendered. Visible only where the liquid is          |
| Top layer             | Bitmoji                   | Default view. Covers the photo wherever there is no liquid |
| Liquid                | A mask, not a drawn shape | Decides, per pixel, how much of the photo shows through    |

Edge detail inside the liquid:

- **Silhouette:** soft threshold, edge width about 2 to 3 px on screen.
- **Refraction band:** a rim about 10 to 14 px wide just inside the edge, where the photo is sampled with a small offset along the mask gradient (6 to 10 px max).
- **Chromatic fringe:** 1 to 2 px split of red, green and blue sampling inside that band. Keep it subtle. If you notice the colour split first, it is too strong.
- **Optional rim light:** a 1 px highlight of white at 35% on the top-left of the rim, to tie it to the Liquid Glass language elsewhere on the site.

Do not add: outlines, drop shadows around the blob, glow, or a visible custom cursor. The system cursor stays.

---

## 4. Motion specification

### 4.1 Cursor following

| Item                | Spec                                                                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Smoothing           | Time-based exponential, `tau = 0.06 s` for the head                                                                                                               |
| Stretch             | A second, slower follower with `tau = 0.14 s`. The gap between head and tail is what stretches the blob along its direction of travel                             |
| Speed               | Measured as distance over time, smoothed over about 80 ms                                                                                                         |
| Radius              | `r = clamp(rMin + speed * k, rMin, rMax)`. Starting values: `rMin` 60 px, `rMax` 110 px at 1440 wide. Scale with the portrait's width, not the viewport           |
| Gaps between events | Pointer events arrive sparsely during a fast flick. Insert extra blobs along the segment, one every `0.35 * r` pixels, or the trail will look like separate beads |

### 4.2 Trail and decay

| Item           | Spec                                                                                                                                                              |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trail          | Emerges from the mask fading, not from a list of dots. Newer blobs are strong, older ones weak, so the tail tapers on its own                                     |
| Persistence    | The mask fades to about 0 in 0.9 to 1.2 s after the cursor stops                                                                                                  |
| Decay          | Frame-rate independent: `decay = persistence ^ (dt * 60)`                                                                                                         |
| Taper          | The blob shrinks toward the tail because the threshold cuts the weaker, older field first                                                                         |
| Organic wobble | Low-frequency noise added to the mask before the threshold. Amount: 4 to 8% of the threshold. Speed: slow enough that you only notice it when the cursor is still |

### 4.3 Enter, idle, exit

| State                        | Behaviour                                                                                           | Timing                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Enter                        | Blob appears at the pointer entry point, growing from 40% to 100% of its radius with opacity 0 to 1 | 160 ms, `cubic-bezier(0.23, 1, 0.32, 1)`. Never from zero size |
| Moving                       | Full behaviour above                                                                                | continuous                                                     |
| Idle (pointer still, inside) | Blob eases to `rMin`, wobble continues, then fades                                                  | idle delay 250 ms, fade 700 ms                                 |
| Exit (pointer leaves)        | Trail keeps fading. No sudden cut                                                                   | 800 to 1000 ms                                                 |
| Press and hold               | Radius grows by 25% while held                                                                      | 120 ms in, 200 ms out                                          |
| Click or tap                 | Toggles **lock** (section 4.4)                                                                      |                                                                |

### 4.4 Lock mode (also the keyboard and touch path)

The live site's markup contains "tap to lock" and "Back to scroll" labels near its hero. I read this as a lock and unlock interaction, but I could not confirm its exact behaviour. For your portrait, define it like this:

| Item      | Spec                                                                                                      |
| --------- | --------------------------------------------------------------------------------------------------------- |
| Trigger   | Click or tap on the portrait, or Enter or Space when focused                                              |
| Effect    | The liquid expands from the pointer (or the centre for keyboard) until the whole portrait shows the photo |
| Duration  | 600 ms out, 450 ms back (exit is faster than enter)                                                       |
| Easing    | `cubic-bezier(0.32, 0.72, 0, 1)`                                                                          |
| Hint text | "Tap to reveal" before, "Tap to go back" after, 13 px, `--ink-2`, announced through `aria-live="polite"`  |

### 4.5 First-visit hint

Touch screens have no hover, so teach the gesture once. On first load, when the portrait is 50% visible: run a scripted ghost cursor along a gentle S-curve for about 1.6 s. Skip it if `prefers-reduced-motion` is on, and never repeat it in the same session.

---

## 5. Recommended architecture

### 5.1 Pipeline (WebGL2, three small passes)

| Pass         | Does                                                                       | Notes                                                                                                 |
| ------------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1. Splat     | Fades the previous mask, then adds Gaussian blobs at new pointer positions | Render target at **a quarter of the container size** (min 256 px wide). Additive blending, clamp at 1 |
| 2. Smooth    | Small separable blur of the mask (2 passes, 5 to 9 taps)                   | Radius about 2 texels. Merges nearby blobs                                                            |
| 3. Composite | Threshold, refraction, fringe, then mix of the Bitmoji and photo           | Runs at full canvas resolution                                                                        |

Mask format: prefer a half-float render target. If you must use 8-bit, decay by **subtracting** at least 2/255 per frame instead of multiplying, or the mask never reaches exactly zero and a faint ghost stays forever.

### 5.2 Composite shader sketch

```glsl
// uMask: smoothed splat field (0..1)   uTop: Bitmoji   uBase: photo
float m   = texture(uMask, uv).r + (noise(uv * uNoiseScale + uTime * uNoiseSpeed) - 0.5) * uNoiseAmp;
float a   = smoothstep(uThreshold - uEdge, uThreshold + uEdge, m);        // liquid silhouette

vec2 t    = 1.0 / uMaskSize;                                              // one mask texel
vec2 grad = vec2(texture(uMask, uv + vec2(t.x, 0.0)).r - texture(uMask, uv - vec2(t.x, 0.0)).r,
                 texture(uMask, uv + vec2(0.0, t.y)).r - texture(uMask, uv - vec2(0.0, t.y)).r);
float rim = a * (1.0 - smoothstep(uThreshold, uThreshold + uRimWidth, m)); // band just inside the edge
vec2 off  = grad * uRefraction * rim;

vec3 photo = vec3(texture(uBase, uv + off * (1.0 + uFringe)).r,
                  texture(uBase, uv + off).g,
                  texture(uBase, uv + off * (1.0 - uFringe)).b);

outColor = vec4(mix(texture(uTop, uv).rgb, photo, a), 1.0);
```

`uv` here is screen-space within the portrait (0 to 1 over its box), so both images and the mask line up by construction.

### 5.3 Do you need a full fluid simulation?

| Option                                                                           | Look                                                                    | Cost                                     | Verdict                                                                        |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------ |
| A. Splat, blur, threshold (above)                                                | Liquid blob with a tapered trail                                        | Low                                      | **Recommended.** Gets about 90% of the look for a flat portrait                |
| B. Real fluid sim (Navier-Stokes style, as in the open-source WebGL fluid demos) | Wispy swirls and curl, the mask stirs and drifts after the cursor stops | Several passes and larger render targets | Only if you want swirl and drift. Start with A, add B only if A feels too tidy |
| C. Canvas 2D with a blur and contrast filter, or an SVG goo filter               | Decent blob, weaker edge and no refraction                              | Medium, CPU-bound on large areas         | Fallback only                                                                  |

Library: raw WebGL2 or **OGL** (about 30 KB, with a fluid-distortion example in its docs). Avoid pulling in all of three.js (hundreds of KB) for one portrait.

---

## 6. Parameters (starting values)

The Framer clone lists 16 controls. Use the same families so you can tune by feel. Values assume a portrait about 320 px wide. Scale radii with the portrait width.

| Parameter     | Start                           | Range        | What it changes                          |
| ------------- | ------------------------------- | ------------ | ---------------------------------------- |
| `rMin`        | 60 px                           | 40 to 80     | Blob size at rest                        |
| `rMax`        | 110 px                          | 80 to 150    | Blob size when moving fast               |
| `headTau`     | 0.06 s                          | 0.04 to 0.10 | How tightly the blob follows the pointer |
| `tailTau`     | 0.14 s                          | 0.10 to 0.25 | How much the blob stretches              |
| `persistence` | 0.94 per frame at 60 Hz         | 0.90 to 0.97 | Trail length                             |
| `threshold`   | 0.5                             | 0.4 to 0.6   | How "fat" the liquid is                  |
| `edge`        | 0.05                            | 0.02 to 0.10 | Edge softness                            |
| `noiseScale`  | 3                               | 1 to 6       | Size of the edge wobble                  |
| `noiseAmp`    | 0.06                            | 0 to 0.12    | Strength of the wobble                   |
| `noiseSpeed`  | 0.15                            | 0.05 to 0.4  | Speed of the wobble                      |
| `refraction`  | 0.012 (of the portrait's width) | 0 to 0.03    | Glass bend at the rim                    |
| `fringe`      | 0.12                            | 0 to 0.25    | Colour split                             |
| `rimWidth`    | 0.12                            | 0.06 to 0.2  | Width of the glass band                  |
| `idleDelay`   | 250 ms                          | 100 to 600   | Time before shrinking when still         |
| `fadeIn`      | 160 ms                          | 80 to 240    | Entry                                    |
| `fadeOut`     | 900 ms                          | 600 to 1400  | Exit                                     |

Tune with the effect playing at **25% speed** first (shape and edge), then at full speed (feel), then on a real phone. Come back the next day with fresh eyes.

---

## 7. Input, accessibility and fallbacks

| Case                                      | Behaviour                                                                                                                           |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Mouse                                     | Full effect on `pointermove` over the portrait                                                                                      |
| Touch                                     | A finger drag reveals. Use `touch-action: pan-y` so vertical page scroll still works. Tap toggles lock. First-visit hint plays once |
| Keyboard                                  | Portrait is a `<button>` with `aria-pressed`. Enter or Space toggles lock. Visible focus ring: 2 px accent, 3 px offset             |
| Screen reader                             | `aria-label`: "Portrait of Pranav, illustrated. Press to show the photo." The live-region hint announces the state                  |
| `prefers-reduced-motion`                  | No trail, no wobble, no ghost cursor. Click, tap or Enter cross-fades between the two images over 200 ms                            |
| `prefers-reduced-transparency` / contrast | Effect unaffected. The caption label uses a solid fill                                                                              |
| No WebGL2                                 | Fallback to option C (canvas 2D goo). If that fails, lock-mode cross-fade only                                                      |
| WebGL context lost                        | Listen for `webglcontextlost`, stop the loop, show the cross-fade version, rebuild on `webglcontextrestored`                        |
| Missing Bitmoji                           | Show the photo only. No console errors, no broken-image icon                                                                        |
| Resize or rotation                        | `ResizeObserver` rebuilds buffers (debounce 150 ms). Mask is cleared, not stretched                                                 |

The effect is a delight moment, not content. Nothing the visitor needs to read or click may be hidden behind it.

---

## 8. Performance budget

| Item               | Budget                                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Frame rate         | Holds 55+ fps while moving continuously on a mid-range Android phone                                                                   |
| Mask buffer        | Quarter resolution, minimum 256 px wide                                                                                                |
| Device pixel ratio | Capped at 2                                                                                                                            |
| Idle               | Zero animation frames when the mask is empty. Wake on the next pointer move                                                            |
| Off-screen         | Pause with `IntersectionObserver`. Pause when the tab is hidden                                                                        |
| Code size          | Effect code under 25 KB gzipped, with no three.js                                                                                      |
| Images             | Bitmoji and photo, each WebP or AVIF, 1600 x 2000 max, under 150 KB each. `decoding="async"`. Fixed aspect-ratio box so nothing shifts |
| Timing source      | Use `dt` from the frame timestamp, clamped to 1/30 s. Never assume 60 or 120 Hz                                                        |

---

## 9. Asset specification (the reveal only works if the two images match)

| Rule               | Detail                                                                                                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Same canvas        | Both images 4:5, same pixel size, same crop                                                                                                                                                              |
| Same head position | Eye line at 38% of the height. Head centred horizontally. Chin and shoulders at the same y in both                                                                                                       |
| Same scale         | Head width the same in both images. Overlay one on the other at 50% in an image editor before exporting                                                                                                  |
| Background         | Bitmoji on a flat tint (use `--tint-sky #DCEBFF` or `--tint-lilac #E9E3FF`) so it reads as a poster. Photo background left natural or softly blurred. The contrast between the two is part of the reveal |
| Photo grade        | Slightly lift shadows so the photo does not feel heavier than the Bitmoji                                                                                                                                |
| Edges              | No white borders or drop shadows baked into either image                                                                                                                                                 |
| Your photo         | Your current photo has the face in the upper third, so crop to 4:5 with the face centred at 38% height                                                                                                   |

---

## 10. QA and acceptance gates

Run on the production build.

**Feel (frame by frame at 25% speed, then full speed)**

- [ ] A fast flick across the portrait leaves one continuous tapered trail, with no beads or gaps.
- [ ] Stopping the pointer makes the blob settle round, shrink and fade with no pop.
- [ ] Leaving and re-entering mid-fade retargets smoothly. Nothing restarts from zero.
- [ ] The edge has no stair-stepping at 2x device pixel ratio.
- [ ] Refraction and colour fringe are visible only when you look for them.

**Behaviour**

- [ ] Motion speed is identical on a 60 Hz and a 120 Hz display.
- [ ] After the cursor leaves, the mask reaches zero within 1.2 s and the animation loop stops (verify in the performance panel).
- [ ] Mouse, touch, keyboard and reduced-motion paths all work, each tested on its own.
- [ ] Missing Bitmoji, lost WebGL context, and rotation do not throw errors.

**Performance**

- [ ] 10 seconds of continuous movement shows no long tasks over 16 ms.
- [ ] Effect code is under 25 KB gzipped. Page first load stays under your 0.6 MB budget.

**Design**

- [ ] The hero text, buttons and badge stay readable over the effect at all times.
- [ ] The result still looks finished with the effect switched off (the cross-fade version).

---

## 11. Sources

- Awwwards listing for the site (Site of the Day, then Site of the Year 2025): awwwards.com/sites/lando-norris
- OFF+BRAND case study: itsoffbrand.com/our-work/lando-norris
- WebGPU.com showcase (WebGL, Rive, Webflow): webgpu.com/showcase/mclaren-f1-driver-lando-norris-official-website
- DesignRush design write-up (the "reactive, blob-like overlays" description): designrush.com/best-designs/websites/lando-norris-website-design
- three.js forum thread, "How to recreate this liquid blob masking cursor effect from landonorris.com?": discourse.threejs.org/t/how-to-recreate-this-liquid-blob-masking-cursor-effect-from-landonorris-com/87857
- Framer "Liquid Mask Cursor" component page (feature and control list for this effect family): framer.com/marketplace/components/liquid-mask-cursor
- YouTube: "Lando Norris Personal Website Remake" (youtube.com/watch?v=aOEIEFkUU0A). Worth watching before you tune. I only read its description.

---

## 12. Next step

When you are ready to build it, give me the final Bitmoji and the cropped photo (same framing, section 9) and I will implement the effect to this spec, then test it with the gates in section 10 and report what I measured.
