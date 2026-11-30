import {
  newAudioClip,
  newAudioSource,
  newAudioTrack,
  newPattern,
  newPatternBlock,
  newProject,
  newRhythmTrack,
} from "./factory";
import type { ProjectFile } from "./model";
import { serialize } from "./serialize";
import { validate } from "./validate";
import demoText from "../../fixtures/projects/demo/project.carabo?raw";

function demo(): ProjectFile {
  return JSON.parse(demoText) as ProjectFile;
}

/** A 3/4 project that uses every kind of element and moves many values away from their defaults. */
function richProject(): ProjectFile {
  const project = newProject();
  project.tempoBpm = 97;
  project.timeSignature = "3/4";

  const first = newPattern("pat-2", "Patrón 1", "3/4");
  first.steps[0]![0] = 2;
  first.steps[7]![11] = 3;
  const second = {
    ...newPattern("pat-3", "Variación «B»", "3/4"),
    bars: 4 as const,
    steps: Array.from({ length: 8 }, (_, row) =>
      Array.from({ length: 48 }, (_, step) => (row + step) % 4),
    ),
  };
  const rhythm = newRhythmTrack(
    "trk-1",
    "Ritmo 1",
    0,
    first,
    newPatternBlock("blk-4", "pat-2", 0, 16, 1),
  );
  rhythm.kitId = "electronic";
  rhythm.patterns.push(second);
  rhythm.blocks.push(newPatternBlock("blk-5", "pat-3", 8, 4, 2));
  rhythm.rows[0]!.gainDb = -6;
  rhythm.rows[3]!.mute = true;
  rhythm.strip = {
    gainDb: -3.5,
    pan: -50,
    mute: false,
    solo: true,
    effects: [
      { type: "eq", enabled: true, lowDb: 1.5, midDb: -3, highDb: 4.5 },
      { type: "reverb", enabled: true, amount: 40, size: 70 },
    ],
  };

  const audio = newAudioTrack("trk-6", "Guitarra", 1);
  audio.clips.push({ ...newAudioClip("clip-8", "src-7", 480, 0, 24000, 3), lengthFrames: 60000 });
  audio.clips[0]!.repeat = true;
  project.sources.push(
    newAudioSource("src-7", "import", "audio/import-0001.wav", "Toma – «buena»", 48000, 2),
  );

  project.tracks.push(rhythm, audio);
  project.master.gainDb = -60;
  project.nextId = 9;
  project.nextZ = 4;
  project.view = {
    metronomeEnabled: true,
    loopEnabled: true,
    loopStartBar: 2,
    loopEndBar: 6,
    snapEnabled: false,
    zoom: 96,
  };
  return project;
}

/** A copy of `value` with the keys of every object in reverse order. */
function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([key, item]) => [key, reverseKeys(item)]),
    );
  }
  return value;
}

function readBack(text: string): ProjectFile {
  const result = validate(text);
  if (!result.ok) throw new Error(result.detail);
  return result.project;
}

describe("serialize (05 §5.1)", () => {
  it("RF-023 CA1: saving and reading back gives a deeply equal project", () => {
    expect(validate(serialize(richProject()))).toMatchObject({ ok: true });
    for (const project of [demo(), richProject(), newProject()]) {
      expect(readBack(serialize(project))).toEqual(project);
    }
  });

  it("RF-023 CA1: two serialisations in a row, and one after reading back, are identical", () => {
    for (const project of [demo(), richProject()]) {
      const text = serialize(project);
      expect(serialize(project)).toBe(text);
      expect(serialize(readBack(text))).toBe(text);
    }
  });

  it("writes the keys in the order of the interfaces of 05 §3.1, whatever the object's order", () => {
    const text = serialize(demo());
    expect(serialize(reverseKeys(demo()) as ProjectFile)).toBe(text);
    expect(serialize(reverseKeys(richProject()) as ProjectFile)).toBe(serialize(richProject()));
    // The example of 05 §5.3 is written in that order.
    expect(JSON.stringify(JSON.parse(text))).toBe(JSON.stringify(JSON.parse(demoText)));
  });

  it("writes JSON with 2-space indentation and \\n line breaks, without a byte order mark", () => {
    const project = newProject();
    expect(serialize(project)).toBe(`${JSON.stringify(project, null, 2)}\n`);
    expect(serialize(project)).toBe(`{
  "formatVersion": 1,
  "tempoBpm": 120,
  "timeSignature": "4/4",
  "tracks": [],
  "sources": [],
  "master": {
    "gainDb": 0
  },
  "nextId": 1,
  "nextZ": 1,
  "view": {
    "metronomeEnabled": false,
    "loopEnabled": false,
    "loopStartBar": 0,
    "loopEndBar": 4,
    "snapEnabled": true,
    "zoom": 24
  }
}
`);
    const text = serialize(richProject());
    expect(text.startsWith("{\n")).toBe(true);
    expect(text).not.toMatch(/\r|\t|﻿/);
    expect(text.split("\n").every((line) => /^( {2})*\S/.test(line) || line === "")).toBe(true);
  });

  it("writes each row of steps on a single line", () => {
    const text = serialize(demo());
    expect(text).toContain(`      "patterns": [
        {
          "id": "pat-2",
          "name": "Patrón 1",
          "bars": 1,
          "steps": [
            [2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0],
            [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0],
            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            [2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0],
            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
          ]
        }
      ],`);
    const rows = serialize(richProject()).match(/^ +\[[0-3](, [0-3])*\],?$/gm) ?? [];
    expect(rows.map((row) => row.match(/[0-3]/g)?.length)).toEqual([
      ...new Array<number>(8).fill(12),
      ...new Array<number>(8).fill(48),
    ]);
  });
});
