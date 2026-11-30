import { MAX_SONG_FRAMES } from "./constants";
import { newAudioClip, newAudioSource, newAudioTrack } from "./factory";
import type { AudioTrack, ProjectFile, RhythmTrack } from "./model";
import schemaFile from "./schema/project-1.schema.json";
import { barToStep, framesPerTick, stepToFrame, tickToFrame } from "./time";
import { checkInvariants, schemaErrors, validate, type InvariantId } from "./validate";
import spec05 from "../../docs/spec/05-datos-y-formato.md?raw";
import demoText from "../../fixtures/projects/demo/project.carabo?raw";

const invalidFiles = import.meta.glob<string>("../../fixtures/projects/invalid/*.carabo", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The text of the first JSON code block after a heading of 05. */
function specJsonBlock(heading: string): string {
  const fromHeading = spec05.slice(spec05.indexOf(heading));
  const start = fromHeading.indexOf("```json\n") + "```json\n".length;
  return fromHeading.slice(start, fromHeading.indexOf("```", start));
}

function invalidFile(name: string): string {
  const text = invalidFiles[`../../fixtures/projects/invalid/${name}.carabo`];
  if (text === undefined) throw new Error(`missing fixture ${name}.carabo`);
  return text;
}

function demo(): ProjectFile {
  return JSON.parse(demoText) as ProjectFile;
}

function rhythmTrack(project: ProjectFile): RhythmTrack {
  const track = project.tracks[0];
  if (track?.type !== "rhythm") throw new Error("the demo starts with a rhythm track");
  return track;
}

function audioTrack(project: ProjectFile): AudioTrack {
  const track = project.tracks[1];
  if (track?.type !== "audio") throw new Error("the second track of the demo is an audio track");
  return track;
}

describe("schema and demo project files (07 §7, 08 §3)", () => {
  it("the schema file has exactly the content of 05 §5.2, key order included", () => {
    const specSchema: unknown = JSON.parse(specJsonBlock("### 5.2 Esquema"));
    expect(JSON.stringify(schemaFile)).toBe(JSON.stringify(specSchema));
  });

  it("fixtures/projects/demo/project.carabo is, literally, the example of 05 §5.3", () => {
    expect(demoText).toBe(specJsonBlock("### 5.3 Ejemplo completo"));
  });
});

describe("validate", () => {
  it("RF-021 CA1: the demo project validates and its content is the one 05 §5.3 describes", () => {
    const result = validate(demoText);
    if (!result.ok) throw new Error(result.detail);
    const project = result.project;
    expect(project).toEqual(JSON.parse(specJsonBlock("### 5.3 Ejemplo completo")));

    // «Demo» at 100 quarter notes per minute in 4/4, with one rhythm track and one audio track.
    expect(project.tempoBpm).toBe(100);
    expect(project.timeSignature).toBe("4/4");
    expect(project.tracks.map((track) => track.type)).toEqual(["rhythm", "audio"]);
    expect(framesPerTick(project.tempoBpm)).toBe(30);

    // A basic rock pattern placed on bars 1 to 16: the block takes up steps 0 to 255.
    const rhythm = rhythmTrack(project);
    expect(rhythm.patterns).toHaveLength(1);
    const block = rhythm.blocks[0]!;
    expect(block.patternId).toBe(rhythm.patterns[0]!.id);
    expect(barToStep(block.startBar, "4/4")).toBe(0);
    expect(barToStep(block.startBar + block.lengthBars, "4/4") - 1).toBe(255);

    // A 12-second take recorded from bar 5, whose region drops the 50 ms (2 400 frames) of latency.
    const clip = audioTrack(project).clips[0]!;
    const source = project.sources.find((s) => s.id === clip.sourceId)!;
    expect(source.kind).toBe("take");
    expect(source.frames).toBe(12 * 48000);
    const startFrame = tickToFrame(clip.startTick, project.tempoBpm);
    expect(startFrame).toBe(460800);
    expect(startFrame / 48000).toBe(9.6);
    expect(startFrame + clip.lengthFrames).toBe(1034400);
    expect(clip.regionStartFrame).toBe(2400);
    expect(clip.regionStartFrame + clip.regionLengthFrames).toBe(source.frames);
  });

  it("RF-034 CA1: a file with formatVersion 2 is rejected as newer, not as damaged", () => {
    expect(validate(invalidFile("format-version-2"))).toMatchObject({
      ok: false,
      problem: "newerVersion",
    });
  });

  it("tells a newer version apart even when the rest of the file does not meet the schema", () => {
    expect(validate('{ "formatVersion": 3 }')).toMatchObject({
      ok: false,
      problem: "newerVersion",
    });
  });

  it.each([
    ["json-missing-brace", /^invalid JSON/],
    ["schema-missing-tracks", /^schema: .*tracks/],
    ["schema-tempo-300", /^schema: \/tempoBpm/],
  ])("rejects %s as damaged, for its reason (08 §4.4)", (name, detail) => {
    expect(validate(invalidFile(name))).toMatchObject({
      ok: false,
      problem: "damaged",
      detail: expect.stringMatching(detail) as unknown,
    });
  });

  it("rejects as damaged anything that is not a project", () => {
    for (const text of ["", "null", "[]", '"project"', '{ "formatVersion": "2" }']) {
      expect(validate(text)).toMatchObject({ ok: false, problem: "damaged" });
    }
  });

  // DI-44: INV-01, INV-03 and INV-12 cannot be broken without breaking the schema too.
  const alsoInSchema = new Set(["INV-01", "INV-03", "INV-12"]);
  const invariantIds = Array.from(
    { length: 14 },
    (_, i) => `INV-${String(i + 1).padStart(2, "0")}` as InvariantId,
  );

  it.each(invariantIds)(
    "rejects the file of %s, which breaks only that invariant (08 §4.4)",
    (id) => {
      const text = invalidFile(id.toLowerCase());
      const result = validate(text);
      expect(result).toMatchObject({ ok: false, problem: "damaged" });

      const value: unknown = JSON.parse(text);
      expect(checkInvariants(value as ProjectFile)).toEqual([id]);
      if (alsoInSchema.has(id)) {
        expect(schemaErrors(value)).not.toEqual([]);
      } else {
        expect(schemaErrors(value)).toEqual([]);
        expect(result).toMatchObject({ detail: `invariants: ${id}` });
      }
    },
  );
});

describe("schemaErrors", () => {
  it("is empty for the demo project and lists where a value breaks the schema", () => {
    expect(schemaErrors(demo())).toEqual([]);
    const project = { ...demo(), nextZ: 0 };
    expect(schemaErrors(project).join()).toMatch(/\/nextZ/);
  });
});

describe("checkInvariants (05 §4)", () => {
  it("is empty for the demo project", () => {
    expect(checkInvariants(demo())).toEqual([]);
  });

  it("INV-02: an id whose number is not less than nextId", () => {
    expect(checkInvariants({ ...demo(), nextId: 6 })).toEqual(["INV-02"]);
    expect(checkInvariants({ ...demo(), nextId: 8 })).toEqual([]);
  });

  it("INV-03: a rhythm track with no patterns or with more than MAX_PATTERNS_PER_TRACK", () => {
    const empty = demo();
    rhythmTrack(empty).patterns = [];
    rhythmTrack(empty).blocks = [];
    expect(checkInvariants(empty)).toEqual(["INV-03"]);

    const full = demo();
    const pattern = rhythmTrack(full).patterns[0]!;
    rhythmTrack(full).patterns = Array.from({ length: 33 }, (_, i) => ({
      ...pattern,
      id: `pat-${100 + i}`,
    }));
    rhythmTrack(full).blocks = [];
    full.nextId = 200;
    expect(checkInvariants(full)).toEqual(["INV-03"]);
  });

  it("INV-04: a pattern of the wrong length for its time signature, or a level out of 0..3", () => {
    const threeFour = { ...demo(), timeSignature: "3/4" as const };
    expect(checkInvariants(threeFour)).toEqual(["INV-04"]);

    const level = demo();
    rhythmTrack(level).patterns[0]!.steps[0]![1] = 4;
    expect(checkInvariants(level)).toEqual(["INV-04"]);
  });

  it("INV-08: a clip with repeat may be longer than its region", () => {
    const project = demo();
    const clip = audioTrack(project).clips[0]!;
    clip.lengthFrames = 600000;
    expect(checkInvariants(project)).toEqual(["INV-08"]);
    clip.repeat = true;
    expect(checkInvariants(project)).toEqual([]);
  });

  it("INV-09: a clip may end exactly at MAX_SONG_FRAMES but not after", () => {
    const project = demo();
    const clip = audioTrack(project).clips[0]!;
    // At 100 bpm a tick is exactly 30 frames.
    clip.startTick = (MAX_SONG_FRAMES - clip.lengthFrames) / 30;
    expect(checkInvariants(project)).toEqual([]);
    clip.startTick += 1;
    expect(checkInvariants(project)).toEqual(["INV-09"]);
  });

  it("INV-09: a block may end exactly at MAX_SONG_FRAMES but not after", () => {
    const project = demo();
    const block = rhythmTrack(project).blocks[0]!;
    // At 100 bpm in 4/4 a bar lasts 2.4 s, so 250 bars are exactly 10 minutes.
    block.lengthBars = 250;
    expect(stepToFrame(barToStep(250, "4/4"), 100)).toBe(MAX_SONG_FRAMES);
    expect(checkInvariants(project)).toEqual([]);
    block.startBar = 1;
    expect(checkInvariants(project)).toEqual(["INV-09"]);
  });

  it("INV-10: z values may repeat across lanes, but every z is less than nextZ", () => {
    const project = demo();
    audioTrack(project).clips[0]!.z = 1;
    expect(checkInvariants(project)).toEqual([]);
    expect(checkInvariants({ ...demo(), nextZ: 2 })).toEqual(["INV-10"]);
  });

  it("INV-11: two sources with the same file", () => {
    const project = demo();
    const first = project.sources[0]!;
    project.sources.push(newAudioSource("src-7", "take", first.file, "Toma 2", 48000, 1));
    project.tracks.push({
      ...newAudioTrack("trk-8", "Audio 2", 2),
      clips: [newAudioClip("clip-9", "src-7", 0, 0, 48000, 3)],
    });
    project.nextId = 10;
    project.nextZ = 4;
    expect(checkInvariants(project)).toEqual(["INV-11"]);
    project.sources[1]!.file = "audio/take-0002.wav";
    expect(checkInvariants(project)).toEqual([]);
  });

  it("INV-13: names of NAME_MAX_CHARS characters, counted as characters, are valid", () => {
    const project = demo();
    rhythmTrack(project).name = "🥁".repeat(40);
    expect(checkInvariants(project)).toEqual([]);
    rhythmTrack(project).patterns[0]!.name = "Patrón 1 ";
    expect(checkInvariants(project)).toEqual(["INV-13"]);
  });

  it("INV-13: a track name over NAME_MAX_CHARS, or a source name over 255 characters", () => {
    const track = demo();
    audioTrack(track).name = "a".repeat(41);
    expect(checkInvariants(track)).toEqual(["INV-13"]);

    const source = demo();
    source.sources[0]!.name = "a".repeat(255);
    expect(checkInvariants(source)).toEqual([]);
    source.sources[0]!.name = "a".repeat(256);
    expect(checkInvariants(source)).toEqual(["INV-13"]);
  });

  it("lists every broken invariant, in order", () => {
    const project = demo();
    project.view.loopEndBar = 0;
    project.nextZ = 1;
    project.tracks = [...project.tracks, ...project.tracks];
    expect(checkInvariants(project)).toEqual(["INV-02", "INV-10", "INV-14"]);
  });
});
