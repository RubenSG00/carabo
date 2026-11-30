// Reading a project file (RF-021, RF-034): the text must be JSON, carry a format version this
// program knows, meet the schema of 05 §5.2 and every invariant of 05 §4.
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020";
import {
  FORMAT_VERSION,
  KIT_ROWS,
  MAX_PATTERNS_PER_TRACK,
  MAX_SONG_FRAMES,
  MAX_TRACKS,
  NAME_MAX_CHARS,
} from "./constants";
import type { AudioClip, AudioTrack, ProjectFile, RhythmTrack } from "./model";
import schema from "./schema/project-1.schema.json";
import { barToStep, stepToFrame, stepsPerBar, tickToFrame } from "./time";

/** Why a project file cannot be opened: E-100 or E-101 (04 §6.5). */
export type ProjectFileProblem = "damaged" | "newerVersion";

export type ValidationResult =
  { ok: true; project: ProjectFile } | { ok: false; problem: ProjectFileProblem; detail: string }; // detail goes to the log

export type InvariantId =
  | "INV-01"
  | "INV-02"
  | "INV-03"
  | "INV-04"
  | "INV-05"
  | "INV-06"
  | "INV-07"
  | "INV-08"
  | "INV-09"
  | "INV-10"
  | "INV-11"
  | "INV-12"
  | "INV-13"
  | "INV-14";

/** Highest level of a hit (glossary: Nivel). */
const MAX_LEVEL = 3;
/** Longest name of an audio file (INV-13). */
const SOURCE_NAME_MAX_CHARS = 255;

let schemaValidator: ValidateFunction | undefined;

/**
 * The validator of the schema. Ajv writes it as code and runs it with `new Function`, so it is
 * built on first use and not when the module loads (DI-47).
 */
function schemaValidatorFunction(): ValidateFunction {
  schemaValidator ??= new Ajv2020().compile(schema);
  return schemaValidator;
}

/** Where and how a value breaks the schema of 05 §5.2; empty if it meets it. */
export function schemaErrors(value: unknown): string[] {
  const matches = schemaValidatorFunction();
  if (matches(value)) return [];
  return (matches.errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message}`);
}

function damaged(detail: string): ValidationResult {
  return { ok: false, problem: "damaged", detail };
}

/** RF-021, RF-034: the project in `text`, or why it cannot be opened. */
export function validate(text: string): ValidationResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return damaged(`invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }

  // RF-034: checked before the schema, which only admits version 1, to tell it apart from damage.
  const formatVersion: unknown =
    typeof value === "object" && value !== null && "formatVersion" in value
      ? value.formatVersion
      : undefined;
  if (typeof formatVersion === "number" && formatVersion > FORMAT_VERSION) {
    return { ok: false, problem: "newerVersion", detail: `formatVersion ${formatVersion}` };
  }

  const errors = schemaErrors(value);
  if (errors.length > 0) return damaged(`schema: ${errors.join("; ")}`);
  const project = value as ProjectFile; // it meets the schema

  const broken = checkInvariants(project);
  if (broken.length > 0) return damaged(`invariants: ${broken.join(", ")}`);
  return { ok: true, project };
}

// ---- Invariants (05 §4) ----

function rhythmTracks(project: ProjectFile): RhythmTrack[] {
  return project.tracks.filter((track): track is RhythmTrack => track.type === "rhythm");
}

function audioTracks(project: ProjectFile): AudioTrack[] {
  return project.tracks.filter((track): track is AudioTrack => track.type === "audio");
}

function clips(project: ProjectFile): AudioClip[] {
  return audioTracks(project).flatMap((track) => track.clips);
}

function allDistinct(values: readonly unknown[]): boolean {
  return new Set(values).size === values.length;
}

/** Length in characters (code points), as the schema counts it. */
function charCount(text: string): number {
  return [...text].length;
}

function isValidName(name: string): boolean {
  const length = charCount(name);
  return length >= 1 && length <= NAME_MAX_CHARS && !name.startsWith(" ") && !name.endsWith(" ");
}

function allIds(project: ProjectFile): string[] {
  return [
    ...project.tracks.map((track) => track.id),
    ...rhythmTracks(project).flatMap((track) => [
      ...track.patterns.map((pattern) => pattern.id),
      ...track.blocks.map((block) => block.id),
    ]),
    ...clips(project).map((clip) => clip.id),
    ...project.sources.map((source) => source.id),
  ];
}

/** The `<n>` of an id `<prefix>-<n>` (05 §3.2). */
function idNumber(id: string): number {
  return Number(id.slice(id.lastIndexOf("-") + 1));
}

/** Each lane with the z of its elements: the blocks of a rhythm track or the clips of an audio one. */
function laneZs(project: ProjectFile): number[][] {
  return project.tracks.map((track) =>
    track.type === "rhythm" ? track.blocks.map((block) => block.z) : track.clips.map((c) => c.z),
  );
}

/** 05 §2.3: where each block and each clip ends. */
function endFrames(project: ProjectFile): number[] {
  const { tempoBpm, timeSignature } = project;
  const blockEnds = rhythmTracks(project).flatMap((track) =>
    track.blocks.map((block) =>
      stepToFrame(barToStep(block.startBar + block.lengthBars, timeSignature), tempoBpm),
    ),
  );
  const clipEnds = clips(project).map(
    (clip) => tickToFrame(clip.startTick, tempoBpm) + clip.lengthFrames,
  );
  return [...blockEnds, ...clipEnds];
}

const INVARIANTS: readonly (readonly [InvariantId, (project: ProjectFile) => boolean])[] = [
  ["INV-01", (p) => p.tracks.length <= MAX_TRACKS],
  ["INV-02", (p) => allDistinct(allIds(p)) && allIds(p).every((id) => idNumber(id) < p.nextId)],
  [
    "INV-03",
    (p) =>
      rhythmTracks(p).every(
        (track) =>
          track.rows.length === KIT_ROWS &&
          track.patterns.length >= 1 &&
          track.patterns.length <= MAX_PATTERNS_PER_TRACK,
      ),
  ],
  [
    "INV-04",
    (p) =>
      rhythmTracks(p).every((track) =>
        track.patterns.every(
          (pattern) =>
            pattern.steps.length === KIT_ROWS &&
            pattern.steps.every(
              (row) =>
                row.length === pattern.bars * stepsPerBar(p.timeSignature) &&
                row.every((level) => Number.isInteger(level) && level >= 0 && level <= MAX_LEVEL),
            ),
        ),
      ),
  ],
  [
    "INV-05",
    (p) =>
      rhythmTracks(p).every((track) =>
        track.blocks.every((block) => track.patterns.some((pat) => pat.id === block.patternId)),
      ),
  ],
  ["INV-06", (p) => clips(p).every((clip) => p.sources.some((s) => s.id === clip.sourceId))],
  [
    "INV-07",
    (p) =>
      clips(p).every((clip) => {
        const source = p.sources.find((s) => s.id === clip.sourceId);
        // A clip without its source breaks INV-06, not this one.
        return (
          source === undefined || clip.regionStartFrame + clip.regionLengthFrames <= source.frames
        );
      }),
  ],
  [
    "INV-08",
    (p) => clips(p).every((clip) => clip.repeat || clip.lengthFrames === clip.regionLengthFrames),
  ],
  ["INV-09", (p) => endFrames(p).every((end) => end <= MAX_SONG_FRAMES)],
  ["INV-10", (p) => laneZs(p).every((zs) => allDistinct(zs) && zs.every((z) => z < p.nextZ))],
  [
    "INV-11",
    (p) =>
      p.sources.every((source) => clips(p).some((clip) => clip.sourceId === source.id)) &&
      allDistinct(p.sources.map((source) => source.file)),
  ],
  [
    "INV-12",
    (p) =>
      p.tracks.every(
        ({ strip: { effects } }) =>
          effects.length === 2 && effects[0]?.type === "eq" && effects[1]?.type === "reverb",
      ),
  ],
  [
    "INV-13",
    (p) =>
      p.tracks.every((track) => isValidName(track.name)) &&
      rhythmTracks(p).every((track) => track.patterns.every((pat) => isValidName(pat.name))) &&
      p.sources.every((s) => charCount(s.name) >= 1 && charCount(s.name) <= SOURCE_NAME_MAX_CHARS),
  ],
  ["INV-14", (p) => p.view.loopStartBar >= 0 && p.view.loopEndBar > p.view.loopStartBar],
];

/**
 * The invariants of 05 §4 that `project` breaks, in order; empty if it meets them all. It takes
 * the view state too, because INV-14 is about the loop (DI-45).
 */
export function checkInvariants(project: ProjectFile): InvariantId[] {
  return INVARIANTS.filter(([, holds]) => !holds(project)).map(([id]) => id);
}
