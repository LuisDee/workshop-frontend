# Reel shot list

Task 3.1b. Source: the teacher's reel, 720x1280, 23.976 fps, 75.4 s, 21 shots. The reel is not in git. The contact sheet is `reel-contact-sheet.jpg` (one mid-shot frame per shot, numbered).

How it was found, with `lab/tools/` and ffmpeg only.

- Cuts: `ffmpeg -vf "select='gt(scene,0.25)'"` found 19 cuts. A lower threshold (0.03 to 0.15) found one more, at 15.22 s, where the empty wall cuts to the sign close-up, and showed that nothing inside shots 9 and 21 is a cut (the small scores are dancers entering and the camera push). The end fade at 74.9 s is not counted.
- Motion: mean absolute luma difference between frames sampled at 4 fps, per shot. High is 20 or more, medium 12 to 20, low under 12. Shots under 0.5 s have fewer than two samples.
- Type zone: each frame cut into thirds from top to bottom. The third with the lowest horizontal edge density is the quietest, and it is where type sits with the least fight. The "sign readable" column was judged by eye on the contact sheet.
- The studio's marquee sign shows in 12 of 21 shots, fully or in part. The owner asked that its words are never used as text, and that the hero avoid shots where it reads. No long enough window avoids it. The hero loop (inside shot 9, 10.65 to 15.15 s) is the closest: the two hosts stand in front of it, and part of it still reads. Both scroll loops show it plainly. Task 3.1c kept this rule: the sign stays in the background and the people are never cropped out to hide it. Readable in the hero loop (partly, behind the hosts), the floor loop (all of it, behind the dancers) and the low loop (all of it). It cannot be read in any other cut.

| Shot | Start (s) | Length (s) | Movement | Quiet third | What is in it | Sign readable |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 0.00 | 1.50 | medium (12.7) | bottom | Two dancers in black and heels at a barre, wide, marquee sign behind them | yes, top third |
| 2 | 1.50 | 1.17 | medium (14.0) | bottom | Dancer in leopard-print top at the barre, close; second dancer at the right edge | yes, top |
| 3 | 2.67 | 0.92 | high (31.9) | top | Dancer in leopard top, face and hair, hand on the barre, camera moving | yes, partly |
| 4 | 3.59 | 0.71 | high (26.1) | top | Dancer in black, face and shoulder, barre in the foreground | edge only |
| 5 | 4.30 | 0.88 | medium (13.4) | bottom | Dancer's face and arm, very close, barre blurred in front | no |
| 6 | 5.17 | 0.88 | medium (14.1) | top | Hands on the barre, out of focus, a dancer behind | no |
| 7 | 6.05 | 0.46 | too short to rate | bottom | Dancer touching her hair, sign behind her | yes, top |
| 8 | 6.51 | 0.63 | low (6.3) | top | Whip past a dark doorway, a dancer in heels at the far end, the venue's neon name sign | no |
| 9 | 7.13 | 8.09 | medium (14.4) | top | Static wide of the empty wall and floor. Dancers walk in from far to near and two hosts reach the camera at 11.9 s. Hosts' two-shot from 12 to 15.2 s | yes at the start, mostly hidden once the hosts are close |
| 10 | 15.22 | 3.38 | medium (18.9) | top | Empty wall, the sign's bulbs flash the hosts' two first names in turn, heart-shaped balloons on the floor | the names themselves are the type |
| 11 | 18.60 | 1.54 | medium (17.0) | bottom | Four dancers in heels walking along the wall, camera low | yes, top |
| 12 | 20.15 | 1.25 | medium (15.2) | top | Dancer's back and hand on her top, hair, close | no |
| 13 | 21.40 | 0.63 | high (21.5) | top | Dancer glancing back over her shoulder, a second dancer beside her | no |
| 14 | 22.02 | 1.00 | low (10.9) | top | Dancer in profile, looking left, close | no |
| 15 | 23.02 | 1.17 | low (7.2) | bottom | One dancer standing in heels against the wall, left edge dark | yes, top |
| 16 | 24.19 | 0.50 | medium (16.7) | top | Dancer in an orange top leaning forward with long curly hair | yes, partly |
| 17 | 24.69 | 0.75 | medium (14.6) | top | Dancer in profile, headband, looking left | partly |
| 18 | 25.44 | 0.50 | medium (14.4) | bottom | Dancer with her hands together at her chin, sign behind her | yes, top |
| 19 | 25.94 | 0.33 | too short to rate | top | Dancer glancing over her shoulder, hand on her hip | no |
| 20 | 26.28 | 0.38 | too short to rate | top | Dancer in profile, close, hair over one shoulder | no |
| 21 | 26.65 | 48.72 | high (21.0) | top | One uncut take of the whole group dancing in heels. Camera pushes in slowly, ending on a close view of the sign at about 74 s | yes, middle third, until the push-in |

Group in heels: shots 1, 9, 11, 21. Hosts: shots 9 (from 11.9 s) and 10. Feet and heels: 1, 8, 11, 15, 21, and the lower third of 9. Close faces: 2 to 7, 12 to 14, 16 to 20.

## Loops cut from it

Each loop has a 0.5 s dissolve at the seam, so there is no hard cut. Silent. 720x1280, never scaled. Posters are single frames of the loop. Files stay out of git (see the README).

| Loop | Source window | Length | Use | Why |
| --- | --- | --- | --- | --- |
| hero | 10.65 to 15.15 s, inside shot 9 | 4.0 s | Hero | The hosts walk up to the camera. The two hosts the page names, face to camera, standing in front of the sign. Smallest file. |
| floor | 53.0 to 58.5 s, inside shot 21 | 5.5 s | Scroll scene, items 1 to 3 in D, and the scene in B | The whole class dancing in heels, facing the camera for the whole loop. Replaces 50.2 to 55.7 s (task 3.1b), which opened with 1.5 s of the dancers' backs and arms up. The sign is readable. |
| low | 36.0 to 41.5 s, inside shot 21 | 5.5 s | Scroll scene, items 4 to 6 in D | The group in a line, faces to camera. A different move from `floor`, so the scene changes when the items do. The sign is readable. |

Face band. Measured by eye on frames every 0.5 s of each loop, as a fraction of the frame height, hair top to chin: hero 29% to 55%, floor 30% to 58%, low 30% to 58%. The layouts keep that band clear of type. `lab/tools/measure/faces.mjs` maps it to screen pixels and fails when anything covers it.
