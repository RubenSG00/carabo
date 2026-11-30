// Writing project.carabo (05 §5.1). The keys go in the order of the interfaces of 05 §3.1,
// whatever the order of the object received, so saving the same state twice gives identical files.
import type {
  AudioClip,
  AudioSource,
  ChannelStrip,
  EffectUnit,
  Pattern,
  PatternBlock,
  ProjectFile,
  Track,
  ViewState,
} from "./model";

const INDENT = "  ";

function orderedStrip(strip: ChannelStrip): ChannelStrip {
  return {
    gainDb: strip.gainDb,
    pan: strip.pan,
    mute: strip.mute,
    solo: strip.solo,
    effects: strip.effects.map(orderedEffect),
  };
}

function orderedEffect(effect: EffectUnit): EffectUnit {
  return effect.type === "eq"
    ? {
        type: effect.type,
        enabled: effect.enabled,
        lowDb: effect.lowDb,
        midDb: effect.midDb,
        highDb: effect.highDb,
      }
    : { type: effect.type, enabled: effect.enabled, amount: effect.amount, size: effect.size };
}

function orderedPattern(pattern: Pattern): Pattern {
  return { id: pattern.id, name: pattern.name, bars: pattern.bars, steps: pattern.steps };
}

function orderedBlock(block: PatternBlock): PatternBlock {
  return {
    id: block.id,
    patternId: block.patternId,
    startBar: block.startBar,
    lengthBars: block.lengthBars,
    z: block.z,
  };
}

function orderedClip(clip: AudioClip): AudioClip {
  return {
    id: clip.id,
    sourceId: clip.sourceId,
    startTick: clip.startTick,
    lengthFrames: clip.lengthFrames,
    regionStartFrame: clip.regionStartFrame,
    regionLengthFrames: clip.regionLengthFrames,
    repeat: clip.repeat,
    z: clip.z,
  };
}

function orderedTrack(track: Track): Track {
  const base = {
    id: track.id,
    type: track.type,
    name: track.name,
    colorIndex: track.colorIndex,
    strip: orderedStrip(track.strip),
  };
  return track.type === "rhythm"
    ? {
        ...base,
        type: track.type,
        kitId: track.kitId,
        rows: track.rows.map((row) => ({ gainDb: row.gainDb, mute: row.mute })),
        patterns: track.patterns.map(orderedPattern),
        blocks: track.blocks.map(orderedBlock),
      }
    : { ...base, type: track.type, clips: track.clips.map(orderedClip) };
}

function orderedSource(source: AudioSource): AudioSource {
  return {
    id: source.id,
    kind: source.kind,
    file: source.file,
    name: source.name,
    frames: source.frames,
    channels: source.channels,
  };
}

function orderedView(view: ViewState): ViewState {
  return {
    metronomeEnabled: view.metronomeEnabled,
    loopEnabled: view.loopEnabled,
    loopStartBar: view.loopStartBar,
    loopEndBar: view.loopEndBar,
    snapEnabled: view.snapEnabled,
    zoom: view.zoom,
  };
}

function orderedProject(project: ProjectFile): ProjectFile {
  return {
    formatVersion: project.formatVersion,
    tempoBpm: project.tempoBpm,
    timeSignature: project.timeSignature,
    tracks: project.tracks.map(orderedTrack),
    sources: project.sources.map(orderedSource),
    master: { gainDb: project.master.gainDb },
    nextId: project.nextId,
    nextZ: project.nextZ,
    view: orderedView(project.view),
  };
}

/**
 * The JSON text of `value`, as `JSON.stringify(value, null, 2)` writes it, except that the items
 * of an array of rows (`rowsOnOneLine`) are each written on a single line.
 */
function write(value: unknown, indent: string, rowsOnOneLine = false): string {
  const inner = indent + INDENT;
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const items = value.map((item: unknown) =>
      rowsOnOneLine && Array.isArray(item)
        ? `[${item.map((level: unknown) => JSON.stringify(level)).join(", ")}]`
        : write(item, inner),
    );
    return `[\n${items.map((item) => inner + item).join(",\n")}\n${indent}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value);
    if (entries.length === 0) return "{}";
    const lines = entries.map(
      ([key, item]) => `${inner}${JSON.stringify(key)}: ${write(item, inner, key === "steps")}`,
    );
    return `{\n${lines.join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
}

/** The text of project.carabo (05 §5.1); the file ends with a line break (DI-46). */
export function serialize(project: ProjectFile): string {
  return `${write(orderedProject(project), "")}\n`;
}
