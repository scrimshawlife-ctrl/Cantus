# ADR 2 · Evaluate a comparison film based on a fight-animation prompt

**Proposed, 1 January 2027.**

This is a research lead, not a decision. In a post dated 1 January 2027, `andreysuperior` shares a prompt that asks for a fight animation made with Blender and Python. The prompt sets a basic version of the motion beside a full setup. The full version adds weapon-tip trails, slow-motion replays at 0.4x and 0.25x, impact cracks and debris, and synced sounds. The output is a 1920x1080 MP4 at 30 fps with stereo sound. The post gives a prompt, not a measurement. Any claim about the quality of the result comes from the author and has not been verified here.

No character, weapon or fight animation was found in this repository, so the prompt has no direct target. The nearest part is `live/film.mjs`, which records the live instrument with Playwright and ffmpeg for 36 seconds at 30 fps and 1600x900 and writes `reports/Cantus.mp4`. The Blender worker in `engine/` makes drafts and is not a film tool.

The proposal is to evaluate two ideas from the prompt for `live/film.mjs` and to leave the fight scene out. The first is a side-by-side view of a plain and a full render of the same passage. The second is a slow replay of one moment, with its sound handled on purpose. Either would be a separate, optional film. The current film, the golden files and the simulation stay as they are. No code, pin or dependency changes with this record.

The expected benefit is a film that shows what each part of the instrument adds. The risk is that trails, debris or added sounds suggest physics that the model does not compute. ADR 1 keeps the remapping and the room surrogate explicit, and a film should do the same. Slowed sound also changes pitch unless it is processed, which matters for a musical instrument.

Before accepting this, measure the following: whether both halves of a side-by-side film stay in step with the same score, to the frame; the offset between picture and sound after a slow replay; render time and file size next to the current film; and whether viewers can say which effects are computed and which are decoration.

Sources: [post by andreysuperior](https://x.com/andreysuperior/status/2138818324683166071).
