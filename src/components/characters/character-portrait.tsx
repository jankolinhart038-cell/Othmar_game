"use client";

import { useId } from "react";
import type { CharacterAppearance } from "@/features/characters/domain/appearance";
import { getAppearanceFields } from "@/features/characters/domain/appearance";
import type { CharacterRace } from "@/features/characters/domain/races";
import { RACE_DETAILS } from "@/features/characters/domain/races";

const SKIN_COLORS: Record<CharacterAppearance["skinTone"], string> = {
  "pale-ash": "#c7c8c2",
  "stone-grey": "#8f9798",
  "cold-ivory": "#d8d2c4",
  "ash-grey": "#918e88",
  coal: "#5c5d5d",
  charred: "#413e3d",
};

const EYE_COLORS: Record<CharacterAppearance["eyeColor"], string> = {
  "ice-blue": "#9dd8ff",
  "steel-grey": "#bdc6cf",
  "muted-gold": "#e2bd74",
  ember: "#ff8a3d",
  violet: "#b98cff",
  "toxic-green": "#9ee063",
  crimson: "#ff6060",
};

const RUNE_COLORS: Record<CharacterAppearance["runeColor"], string> = {
  "ice-blue": "#82caff",
  steel: "#c2cbd5",
  "muted-gold": "#e2bd74",
  carmine: "#e46473",
  violet: "#ad82ff",
  "ember-orange": "#ff9a4a",
  "toxic-green": "#91e364",
};

function headPath(shape: CharacterAppearance["headShape"]) {
  switch (shape) {
    case "angular":
      return "M160 102 L205 118 L224 158 L212 215 L160 260 L108 215 L96 158 L115 118 Z";
    case "broad":
      return "M160 105 C216 105 238 137 238 177 C238 225 207 258 160 264 C113 258 82 225 82 177 C82 137 104 105 160 105 Z";
    case "narrow":
      return "M160 105 C196 105 214 137 214 177 C214 222 191 250 160 256 C129 250 106 222 106 177 C106 137 124 105 160 105 Z";
    default:
      return "M160 105 C205 105 224 135 224 174 C224 220 198 253 160 260 C122 253 96 220 96 174 C96 135 115 105 160 105 Z";
  }
}

function Hair({ style, color, highlight }: { style: CharacterAppearance["hairStyle"]; color: string; highlight: string }) {
  if (style === "none") return null;
  if (style === "braided") {
    return (
      <g>
        <path d="M101 159 C105 116 128 96 160 96 C192 96 215 116 219 159 C205 138 188 130 160 130 C132 130 115 138 101 159 Z" fill={color} />
        <path d="M105 151 C94 180 96 211 104 235 M215 151 C226 180 224 211 216 235" stroke={color} strokeWidth="14" strokeLinecap="round" fill="none" />
        <path d="M104 164 L110 168 L104 172 L110 176 L104 180 M216 164 L210 168 L216 172 L210 176 L216 180" stroke={highlight} strokeWidth="1" fill="none" opacity="0.55" />
      </g>
    );
  }
  if (style === "long") {
    return (
      <g fill={color}>
        <path d="M99 158 C103 114 128 94 160 94 C192 94 217 114 221 158 C207 135 188 128 160 128 C132 128 113 135 99 158 Z" />
        <path d="M101 145 C88 184 91 232 103 268 C112 240 111 196 118 165 Z M219 145 C232 184 229 232 217 268 C208 240 209 196 202 165 Z" />
      </g>
    );
  }
  if (style === "wild") {
    return (
      <g>
        <path d="M96 158 L82 126 L104 132 L98 106 L126 120 L130 92 L151 114 L166 86 L182 114 L204 96 L204 124 L229 116 L216 148 C205 130 185 122 160 124 C135 122 111 134 96 158 Z" fill={color} />
        <path d="M119 128 L130 105 M150 121 L163 99 M189 121 L201 105" stroke={highlight} strokeWidth="1.5" opacity="0.45" />
      </g>
    );
  }
  return (
    <g>
      <path d="M101 157 C106 117 129 98 160 98 C191 98 214 117 219 157 C206 137 188 129 160 129 C132 129 114 137 101 157 Z" fill={color} />
      <path d="M113 139 C129 124 145 120 160 120 C177 120 192 125 207 139" stroke={highlight} strokeWidth="1" fill="none" opacity="0.4" />
    </g>
  );
}

function FacialHair({ style, color }: { style: CharacterAppearance["facialHair"]; color: string }) {
  if (style === "short-beard") {
    return <path d="M129 224 C142 238 178 238 191 224 C187 246 175 254 160 255 C145 254 133 246 129 224 Z" fill={color} opacity="0.85" />;
  }
  if (style === "full-beard" || style === "braided-beard") {
    return (
      <g>
        <path d="M119 202 C124 244 141 267 160 273 C179 267 196 244 201 202 C190 224 177 231 160 231 C143 231 130 224 119 202 Z" fill={color} opacity="0.9" />
        {style === "braided-beard" ? (
          <path d="M143 232 L137 258 M160 236 L160 268 M177 232 L183 258 M137 239 L143 243 L137 247 L143 251 M160 243 L166 247 L160 251 L166 255 M183 239 L177 243 L183 247 L177 251" stroke="#6c6058" strokeWidth="2" strokeLinecap="round" fill="none" />
        ) : null}
      </g>
    );
  }
  return null;
}

function BoneGrowths({ style, color }: { style: CharacterAppearance["boneGrowths"]; color: string }) {
  if (style === "brow-spurs") {
    return <g fill={color}><path d="M122 160 L111 143 L137 154 Z" /><path d="M198 160 L209 143 L183 154 Z" /></g>;
  }
  if (style === "cheek-spurs") {
    return <g fill={color}><path d="M102 198 L86 205 L106 214 Z" /><path d="M218 198 L234 205 L214 214 Z" /></g>;
  }
  if (style === "spine-crest") {
    return <g fill={color}><path d="M160 279 L149 304 L160 299 L171 304 Z" /><path d="M160 300 L151 320 L160 316 L169 320 Z" opacity="0.8" /></g>;
  }
  return null;
}

function Scars({ style }: { style: CharacterAppearance["scars"] }) {
  if (style === "single-scar") {
    return <path d="M190 184 L199 216" stroke="#5b3a34" strokeWidth="2.5" strokeLinecap="round" />;
  }
  if (style === "battle-scars") {
    return <g stroke="#5b3a34" strokeWidth="2.2" strokeLinecap="round"><path d="M188 180 L199 214 M126 190 L118 216 M140 236 L176 241" /></g>;
  }
  if (style === "ritual-scars") {
    return <g stroke="#5b3a34" strokeWidth="2" strokeLinecap="round"><path d="M187 178 L197 210 M181 186 L202 185 M183 198 L199 201 M128 206 L118 220 L132 225" /></g>;
  }
  return null;
}

function Runes({ pattern, color, filterId }: { pattern: CharacterAppearance["runePattern"]; color: string; filterId: string }) {
  const common = { stroke: color, strokeWidth: 2.2, strokeLinecap: "round" as const, fill: "none", filter: `url(#${filterId})` };
  if (pattern === "rune-lattice") {
    return <g {...common}><path d="M126 153 L194 153 M130 166 L190 166 M140 148 L140 170 M160 148 L160 170 M180 148 L180 170 M116 226 L204 226 M126 219 L126 233 M194 219 L194 233" /></g>;
  }
  if (pattern === "ward-mark") {
    return <g {...common}><path d="M184 185 L199 178 L204 195 L190 205 L184 185 Z M190 188 L198 197 M198 188 L190 197" /></g>;
  }
  if (pattern === "fracture-veins") {
    return <g {...common}><path d="M117 192 L133 188 L146 202 L162 198 L177 212 M133 188 L128 174 M146 202 L143 218 M177 212 L188 205 M203 176 L191 190 L199 202" /></g>;
  }
  if (pattern === "root-vein") {
    return <g {...common}><path d="M160 132 C151 163 168 188 156 222 C150 240 157 256 160 268 M158 168 L140 178 M166 195 L184 204 M155 226 L138 238" /></g>;
  }
  if (pattern === "torn-sigil") {
    return <g {...common}><path d="M181 180 L204 186 L194 200 L207 209 L187 211 L181 180 Z M188 190 L199 203 M199 190 L188 202" /></g>;
  }
  return <g {...common}><path d="M112 164 L208 164 M126 158 L126 170 M144 158 L144 170 M176 158 L176 170 M194 158 L194 170 M133 247 L187 247" /></g>;
}

type CharacterPortraitProps = {
  race: CharacterRace;
  appearance: CharacterAppearance;
  name: string;
  className?: string;
  showSummary?: boolean;
};

export function CharacterPortrait({
  race,
  appearance,
  name,
  className = "",
  showSummary = true,
}: CharacterPortraitProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const mistId = `${id}-mist`;
  const glowId = `${id}-glow`;
  const clipId = `${id}-clip`;
  const isValkor = race === "VALKOR";
  const fields = getAppearanceFields(race);
  const labelFor = (fieldName: keyof CharacterAppearance) =>
    fields.find((field) => field.name === fieldName)?.options
      .find((option) => option.value === appearance[fieldName])?.label;
  const nameLabel = name.trim() || "Unnamed wanderer";

  return (
    <figure className={`character-portrait ${className}`}>
      <svg viewBox="0 0 320 380" role="img" aria-label={`${RACE_DETAILS[race].label} portrait for ${nameLabel}`}>
        <defs>
          <radialGradient id={mistId} cx="50%" cy="28%" r="60%">
            <stop offset="0%" stopColor={isValkor ? "#435b70" : "#5a3f55"} stopOpacity="0.42" />
            <stop offset="100%" stopColor="#0b0f16" stopOpacity="0" />
          </radialGradient>
          <filter id={glowId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <clipPath id={clipId}><rect x="0" y="0" width="320" height="380" /></clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect width="320" height="380" fill={`url(#${mistId})`} />
          <path d="M56 380 C68 318 103 286 137 276 L183 276 C217 286 252 318 264 380 Z" fill={isValkor ? "#1d2b38" : "#2b1e28"} stroke="#2b3540" strokeWidth="2" />
          <path d="M137 276 C145 292 175 292 183 276 L178 314 L142 314 Z" fill={SKIN_COLORS[appearance.skinTone]} />
          <path d={headPath(appearance.headShape)} fill={SKIN_COLORS[appearance.skinTone]} stroke={isValkor ? "#5c6972" : "#5a4c50"} strokeWidth="2.5" />
          <path d="M118 170 L146 170 M174 170 L202 170" stroke={isValkor ? "#5c6972" : "#5a4c50"} strokeWidth="2" strokeLinecap="round" opacity="0.7" />
          <ellipse cx="138" cy="180" rx="10" ry="5.5" fill={EYE_COLORS[appearance.eyeColor]} filter={`url(#${glowId})`} />
          <ellipse cx="182" cy="180" rx="10" ry="5.5" fill={EYE_COLORS[appearance.eyeColor]} filter={`url(#${glowId})`} />
          <circle cx="138" cy="180" r="2" fill="#11151b" />
          <circle cx="182" cy="180" r="2" fill="#11151b" />
          <path d="M154 188 L160 210 L166 210" stroke="#5c5350" strokeWidth="1.5" fill="none" opacity="0.7" />
          <path d="M147 230 C154 235 166 235 173 230" stroke="#4b3b38" strokeWidth="2" fill="none" strokeLinecap="round" />
          <Scars style={appearance.scars} />
          <Runes pattern={appearance.runePattern} color={RUNE_COLORS[appearance.runeColor]} filterId={glowId} />
          <FacialHair style={appearance.facialHair} color={isValkor ? "#30343a" : "#33262b"} />
          <BoneGrowths style={appearance.boneGrowths} color={isValkor ? "#c3c8cc" : "#c2b8ad"} />
          <Hair
            style={appearance.hairStyle}
            color={isValkor ? "#20242b" : "#21191d"}
            highlight={isValkor ? "#8e9aa8" : "#9c7c8a"}
          />
          <path d="M96 118 C112 76 208 76 224 118" stroke={isValkor ? "#6aa8d8" : "#a06ec4"} strokeWidth="1" fill="none" opacity="0.45" />
        </g>
      </svg>
      <figcaption className="character-portrait-caption">
        <strong>{nameLabel}</strong>
        {showSummary && (
          <span>
            {RACE_DETAILS[race].label} · {labelFor("headShape")} · {labelFor("eyeColor")}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
