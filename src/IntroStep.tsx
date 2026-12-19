import React, { useCallback, useEffect, useRef, useState } from "react";
import { Play, Pause, Plus, X, Mic, ChevronDown, Volume2, Check, Loader2 } from "lucide-react";
import {
  BUILTIN_PALETTES, INTRO_FONTS, PALETTE_MODE_LABEL, drawIntroFrame, paletteClarity, paletteSwatches, stackLines,
  type IntroAnim, type IntroLetter, type IntroScene, type Palette, type PaletteMode,
} from "./utils/intro/engine";
import { SOUND_SETS, STEMS, STEM_LABEL, DEFAULT_MIX, auditionPart, playStems, stemsForScene, type Mix, type Playing } from "./utils/intro/sound";
import { allPalettes, newDraft, resolvePalette, type IntroConfig } from "./utils/intro/config";
import { EXAMPLE_TITLE, getAC, prepareIntro, type PreparedIntro } from "./utils/intro/prepare";

interface Props {
  cfg: IntroConfig;
  setCfg: React.Dispatch<React.SetStateAction<IntroConfig>>;
  voiceFile: File | null;
  setVoiceFile: (f: File | null) => void;
  locked: boolean;
}

const ANIMS: { id: IntroAnim; name: string; sub: string }[] = [
  { id: "snap", name: "Warp Snap", sub: "Lines snap on, one by one" },
  { id: "jump", name: "Letter Jump", sub: "Letters hop in a wave" },
  { id: "arrive", name: "Hyperspace", sub: "Lines fly in from the stars" },
];
const LETTERS: { id: IntroLetter; name: string; tip: string }[] = [
  { id: "sticker", name: "Sticker", tip: "Thick dark outline: the clearest on any background" },
  { id: "clean", name: "Clean", tip: "No outline at all, only a soft shadow" },
  { id: "block", name: "Block", tip: "2D extruded letters" },
  { id: "chrome", name: "Chrome", tip: "Glossy gradient letters" },
];

const Slider = ({ label, value, min = 0, max = 150, onChange, disabled }: { label: string; value: number; min?: number; max?: number; onChange: (v: number) => void; disabled?: boolean }) => (
  <label className="intro-mx">
    <span>{label}</span>
    <input type="range" min={min} max={max} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
    <b className="mono">{value}%</b>
  </label>
);

export default function IntroStep({ cfg, setCfg, voiceFile, setVoiceFile, locked }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fillRef = useRef<HTMLElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const voiceInput = useRef<HTMLInputElement>(null);
  const [prep, setPrep] = useState<PreparedIntro | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [editor, setEditor] = useState(false);
  const [mixOpen, setMixOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [saved, setSaved] = useState("");
  const run = useRef<{ raf: number; audio: Playing | null } | null>(null);
  const toggled = useRef(false);
  const mixRef = useRef<Mix>(cfg.mix);
  mixRef.current = cfg.mix;

  const update = useCallback((patch: Partial<IntroConfig>) => setCfg((c) => ({ ...c, ...patch })), [setCfg]);
  const palette = resolvePalette(cfg);
  const palettes = allPalettes(cfg).filter((p) => p.id !== "draft" || editor || cfg.paletteId === "draft");
  const lines = stackLines(cfg.title.trim() || EXAMPLE_TITLE);

  /* ── build the scene whenever a look setting changes (debounced) ── */
  useEffect(() => {
    let dead = false;
    const h = setTimeout(async () => {
      setBusy(true); setError("");
      try {
        const p = await prepareIntro(cfg, voiceFile, EXAMPLE_TITLE);
        if (dead) return;
        setPrep(p);
      } catch (e: any) {
        if (!dead) setError(voiceFile ? "That audio file could not be read. Try a WAV or MP3." : (e?.message || "Could not build the preview"));
      } finally { if (!dead) setBusy(false); }
    }, 140);
    return () => { dead = true; clearTimeout(h); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.title, cfg.paletteId, cfg.custom, cfg.draft, cfg.anim, cfg.letter, cfg.font, cfg.astronaut, cfg.accents, cfg.textSize, cfg.gap, voiceFile]);

  const poster = useCallback((s: IntroScene) => {
    if (canvasRef.current) drawIntroFrame(canvasRef.current, s, Math.max(0, s.flashAt - 0.15));
  }, []);
  const stop = useCallback(() => {
    const r = run.current; if (!r) return;
    cancelAnimationFrame(r.raf); r.audio?.stop(); run.current = null;
    setPlaying(false);
    if (fillRef.current) fillRef.current.style.width = "0%";
    if (clockRef.current) clockRef.current.textContent = "0.0 s";
  }, []);

  // new scene -> stop, repaint the poster frame, pre-render the sound so Play is instant
  useEffect(() => {
    if (!prep) return;
    stop(); poster(prep.scene);
    stemsForScene(prep.scene, cfg.sound).catch(() => { /* surfaced when played */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prep, cfg.sound]);
  useEffect(() => { run.current?.audio?.setMix(cfg.mix); }, [cfg.mix]);
  useEffect(() => stop, [stop]); // stop on leaving the step
  // the first title typed on this visit (empty -> filled) switches the intro on, unless the user already chose
  const prevTitle = useRef(cfg.title);
  useEffect(() => {
    const was = prevTitle.current.trim(); prevTitle.current = cfg.title;
    if (!was && cfg.title.trim() && !cfg.enabled && !toggled.current && !locked) update({ enabled: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.title]);

  const play = async () => {
    if (!prep || !canvasRef.current) return;
    if (run.current) { stop(); return; }
    try {
      const ac = getAC(); await ac.resume();
      const stems = await stemsForScene(prep.scene, cfg.sound);
      const t0 = ac.currentTime + 0.06;
      const audio = playStems(ac, ac.destination, stems, prep.voice, t0, mixRef.current);
      const st = { raf: 0, audio };
      run.current = st; setPlaying(true);
      const loop = () => {
        const t = ac.currentTime - t0;
        if (t > prep.scene.total + 0.35) { stop(); poster(prep.scene); return; }
        drawIntroFrame(canvasRef.current!, prep.scene, Math.max(0, t));
        if (fillRef.current) fillRef.current.style.width = `${Math.min(100, (Math.max(0, t) / prep.scene.total) * 100).toFixed(1)}%`;
        if (clockRef.current) clockRef.current.textContent = `${Math.max(0, t).toFixed(1)} s`;
        st.raf = requestAnimationFrame(loop);
      };
      st.raf = requestAnimationFrame(loop);
    } catch (e: any) { setError(e?.message || "Could not play the preview"); stop(); }
  };

  const hear = async (part: "open" | "snap" | "exit") => {
    try { await auditionPart(getAC(), cfg.anim, cfg.sound, part, mixRef.current); } catch (e: any) { setError(e?.message || "Could not play the sound"); }
  };

  /* ── palettes ── */
  const patchDraft = (p: Partial<Palette>) => { setEditor(true); update({ draft: { ...cfg.draft, ...p }, paletteId: "draft" }); };
  const copyToDraft = () => { const d = newDraft(palette); d.name = palette.id === "draft" ? palette.name : `My ${palette.name}`; setEditor(true); update({ draft: d, paletteId: "draft" }); };
  const saveDraft = () => {
    const np: Palette = { ...cfg.draft, id: `my_${Date.now().toString(36)}`, name: cfg.draft.name.trim() || "My palette" };
    update({ custom: [...cfg.custom, np], paletteId: np.id }); setSaved(np.name); setTimeout(() => setSaved(""), 2200);
  };
  const removeCustom = (id: string) => update({ custom: cfg.custom.filter((p) => p.id !== id), paletteId: cfg.paletteId === id ? BUILTIN_PALETTES[0].id : cfg.paletteId });
  const setColor = (i: number, v: string) => patchDraft({ colors: cfg.draft.colors.map((c, k) => (k === i ? v : c)) });
  const clar = paletteClarity(palette);

  const duration = prep ? Math.ceil(prep.scene.total * 30) / 30 : 0;
  const mix = cfg.mix;
  const setMix = (k: keyof Mix, v: number) => update({ mix: { ...cfg.mix, [k]: v } });
  const voiceLabel = voiceFile ? voiceFile.name : "";

  return (
    <main className="page-body">
      <div className="page-shell">
        <div className="page-hero">
          <span className="eyebrow">Step 04 — Opening title</span>
          <h1 className="h-display">Open with a <em>title card</em></h1>
          <p className="lede">
            A short animated intro with its own sound, placed in front of your film. Type your title, pick a palette,
            press play. When you render, it is added automatically and your own audio starts right after it.
          </p>
        </div>

        <div className="tl-grid">
          <div className="tl-main">
            {/* ═══ PREVIEW ═══ */}
            <section className="panel">
              <div className="panel-head">
                <span className="panel-title">Preview</span>
                <span className="count mono">1080P · 30FPS{prep ? ` · ${duration.toFixed(1)}S` : ""}</span>
                <span className="head-actions">
                  <span className={`badge ${cfg.enabled ? "ok" : "idle"}`}>
                    <i className={`dot ${cfg.enabled ? "ok" : "idle"}`} />{cfg.enabled ? "WILL BE ADDED" : "OFF"}
                  </span>
                </span>
              </div>
              <div className={`intro-stage ${cfg.enabled ? "" : "off"}`}>
                <canvas ref={canvasRef} width={960} height={540} />
                {busy && !prep && <div className="intro-stage-note"><Loader2 className="ic ic-20 spin" /> Preparing preview…</div>}
                {!cfg.enabled && prep && <div className="intro-off-tag mono">NOT IN YOUR FILM · TURN ON →</div>}
              </div>
              <div className="intro-transport">
                <button type="button" className="btn btn-accent" onClick={play} disabled={!prep}>
                  {playing ? <><Pause className="ic ic-14 ic-fill" /> Stop</> : <><Play className="ic ic-14 ic-fill" /> Play with sound</>}
                </button>
                <div className="bar intro-scrub"><i ref={fillRef as any} style={{ width: "0%" }} /></div>
                <span className="mono intro-clock" ref={clockRef}>0.0 s</span>
              </div>
              {error && <div className="note warn" style={{ marginTop: 10 }}><span>{error}</span></div>}
            </section>

            {/* ═══ PALETTE ═══ */}
            <section className="panel">
              <div className="panel-head">
                <span className="panel-title">Palette</span>
                <span className="count mono">{palettes.length} · PICK ONE</span>
                <span className="head-actions">
                  {saved && <span className="chip acc"><Check className="ic ic-12" />Saved “{saved}”</span>}
                  <button type="button" className="mini-btn accent" onClick={() => (editor ? setEditor(false) : copyToDraft())}>
                    {editor ? "Close editor" : <><Plus className="ic ic-12" />Make your own</>}
                  </button>
                </span>
              </div>
              <div className="intro-pals">
                {palettes.map((p) => {
                  const mine = cfg.custom.some((c) => c.id === p.id);
                  return (
                    <div key={p.id} className={`intro-pal ${p.id === cfg.paletteId ? "on" : ""}`}>
                      <button type="button" className="intro-pal-pick" onClick={() => update({ paletteId: p.id })} title={p.desc || p.name}>
                        <span className="intro-sw">{paletteSwatches(p).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                        <span className="intro-pal-name">{p.id === "draft" ? "✎ " : ""}{p.name}</span>
                      </button>
                      {mine && <button type="button" className="intro-pal-x" aria-label={`Delete ${p.name}`} onClick={() => removeCustom(p.id)}><X className="ic ic-12" /></button>}
                    </div>
                  );
                })}
              </div>
              <p className="panel-note">
                {palette.desc || "Your palette."} Letter clarity <b className={clar.outline >= 4.5 ? "ok-t" : ""}>{clar.outline.toFixed(1)}:1</b> against the outline.
              </p>

              {editor && (
                <div className="intro-editor">
                  <div className="intro-ed-row">
                    <label className="intro-f"><span>Name</span>
                      <input className="intro-input" type="text" value={cfg.draft.name} maxLength={40} onChange={(e) => patchDraft({ name: e.target.value })} />
                    </label>
                    <label className="intro-f"><span>How colours are used</span>
                      <select className="intro-select" value={cfg.draft.mode} onChange={(e) => patchDraft({ mode: e.target.value as PaletteMode })}>
                        {(Object.keys(PALETTE_MODE_LABEL) as PaletteMode[]).map((m) => <option key={m} value={m}>{PALETTE_MODE_LABEL[m]}</option>)}
                      </select>
                    </label>
                  </div>
                  <div className="intro-ed-colors">
                    {([["num", "Number"], ["key", "Key words"], ["small", "Small words"], ["out", "Outline"]] as const).map(([k, label]) => (
                      <label key={k} className="intro-f intro-color"><span>{label}</span>
                        <input type="color" value={cfg.draft[k]} onChange={(e) => patchDraft({ [k]: e.target.value } as Partial<Palette>)} />
                      </label>
                    ))}
                  </div>
                  <div className="intro-f"><span>Palette colours <em>(used by “cycle” and “gradient”)</em></span>
                    <div className="intro-chips">
                      {cfg.draft.colors.map((c, i) => <input key={i} type="color" value={c} onChange={(e) => setColor(i, e.target.value)} />)}
                      <button type="button" className="mini-btn" disabled={cfg.draft.colors.length >= 8} onClick={() => patchDraft({ colors: [...cfg.draft.colors, cfg.draft.colors[cfg.draft.colors.length - 1]] })}>+</button>
                      <button type="button" className="mini-btn" disabled={cfg.draft.colors.length <= 2} onClick={() => patchDraft({ colors: cfg.draft.colors.slice(0, -1) })}>−</button>
                    </div>
                  </div>
                  <div className="intro-ed-foot">
                    <button type="button" className="btn btn-accent" onClick={saveDraft}>Save to my palettes</button>
                    <span className="panel-note" style={{ margin: 0 }}>Saved palettes stay in this browser and are used for every film.</span>
                  </div>
                </div>
              )}
            </section>
          </div>

          <aside className="tl-aside">
            {/* ═══ ON / OFF + TITLE ═══ */}
            <div className="panel">
              <div className="panel-head">
                <span className="panel-title">Intro</span>
                <span className="head-actions">
                  <button type="button" className={`power ${cfg.enabled ? "on" : ""}`} disabled={locked}
                    onClick={() => { toggled.current = true; update({ enabled: !cfg.enabled }); }} aria-pressed={cfg.enabled}
                    title={cfg.enabled ? "Remove the intro from your film" : "Add the intro to your film"}>
                    <span className="power-track"><span className="power-knob" /></span>
                    <span className="power-label mono">{cfg.enabled ? "INTRO ON" : "INTRO OFF"}</span>
                  </button>
                </span>
              </div>
              <label className="intro-f" style={{ marginTop: 12 }}><span>Your title</span>
                <textarea className="intro-input intro-title" rows={3} value={cfg.title} placeholder={EXAMPLE_TITLE} spellCheck={false}
                  onChange={(e) => update({ title: e.target.value })} />
              </label>
              <div className="intro-lines">
                {lines.map((l, i) => <span key={i} className={`chip ${l.num ? "acc" : ""}`}>{l.text}</span>)}
              </div>
              <p className="panel-note">
                Each chip is one reveal. Small words get their own smaller line and a leading number gets its own colour.
                Press Enter to stack the lines yourself.
              </p>
              {cfg.enabled && !cfg.title.trim() && <div className="note warn" style={{ marginTop: 10 }}><span>Type a title to include the intro.</span></div>}
              {cfg.enabled && cfg.title.trim() && prep && (
                <div className="note" style={{ marginTop: 10 }}><Check className="ic ic-14" /><span>Adds {duration.toFixed(1)} s at the start of your film.</span></div>
              )}
            </div>

            {/* ═══ LOOK ═══ */}
            <div className="panel">
              <div className="panel-head"><span className="panel-title">Style</span></div>
              <div className="intro-lbl">Animation</div>
              <div className="intro-modes">
                {ANIMS.map((a) => (
                  <button key={a.id} type="button" className={`mode ${cfg.anim === a.id ? "on" : ""}`} onClick={() => update({ anim: a.id })}>
                    <b>{a.name}</b><i>{a.sub}</i>
                  </button>
                ))}
              </div>
              <div className="intro-lbl">Lettering</div>
              <div className="dur-opts" style={{ marginTop: 6 }}>
                {LETTERS.map((l) => (
                  <button key={l.id} type="button" title={l.tip} className={`dur-opt ${cfg.letter === l.id ? "on" : ""}`} onClick={() => update({ letter: l.id })}>{l.name}</button>
                ))}
              </div>
              <button type="button" className="intro-more" onClick={() => setMore((v) => !v)} aria-expanded={more}>
                More options <ChevronDown className={`ic ic-12 ${more ? "flip" : ""}`} />
              </button>
              {more && (
                <div className="intro-moreblock">
                  <label className="intro-f"><span>Font</span>
                    <select className="intro-select" value={cfg.font} onChange={(e) => update({ font: e.target.value })}>
                      {INTRO_FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                    </select>
                  </label>
                  {prep && !prep.fontOk && <p className="panel-note">This font could not be loaded (offline?), so a fallback is shown.</p>}
                  <Slider label="Text size" value={cfg.textSize} min={70} max={125} onChange={(v) => update({ textSize: v })} />
                  <Slider label="Reveal speed" value={Math.round((1.2 - cfg.gap) / 0.95 * 100)} max={100} onChange={(v) => update({ gap: Number((1.2 - (v / 100) * 0.95).toFixed(2)) })} />
                  <label className="intro-check"><input type="checkbox" checked={cfg.astronaut} onChange={(e) => update({ astronaut: e.target.checked })} /> Astronaut mascot waves on every reveal</label>
                  <label className="intro-check"><input type="checkbox" checked={cfg.accents} onChange={(e) => update({ accents: e.target.checked })} /> Snap accents (speed bars + ring)</label>
                </div>
              )}
            </div>

            {/* ═══ SOUND ═══ */}
            <div className="panel">
              <div className="panel-head"><span className="panel-title">Sound</span><span className="count mono">OWN AUDIO</span></div>
              <label className="intro-f" style={{ marginTop: 10 }}><span>Sound design</span>
                <select className="intro-select" value={cfg.sound} onChange={(e) => update({ sound: Number(e.target.value) })}>
                  {SOUND_SETS.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
                </select>
              </label>
              <p className="panel-note">{SOUND_SETS[cfg.sound]?.desc}</p>
              <div className="intro-hear">
                <button type="button" className="mini-btn" onClick={() => hear("open")}><Volume2 className="ic ic-12" />Opening</button>
                <button type="button" className="mini-btn" onClick={() => hear("snap")}><Volume2 className="ic ic-12" />Line snap</button>
                <button type="button" className="mini-btn" onClick={() => hear("exit")}><Volume2 className="ic ic-12" />Exit</button>
              </div>
              <Slider label="Volume" value={mix.master} onChange={(v) => setMix("master", v)} />
              <button type="button" className="intro-more" onClick={() => setMixOpen((v) => !v)} aria-expanded={mixOpen}>
                Mixer <ChevronDown className={`ic ic-12 ${mixOpen ? "flip" : ""}`} />
              </button>
              {mixOpen && (
                <div className="intro-moreblock">
                  {STEMS.map((s) => <React.Fragment key={s}><Slider label={STEM_LABEL[s]} value={mix[s]} onChange={(v) => setMix(s, v)} /></React.Fragment>)}
                  <Slider label={STEM_LABEL.voice} value={mix.voice} onChange={(v) => setMix("voice", v)} />
                  <button type="button" className="mini-btn wide" onClick={() => update({ mix: { ...DEFAULT_MIX } })}>Reset mix</button>
                </div>
              )}
              <div className="intro-voice">
                <input ref={voiceInput} type="file" accept="audio/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setVoiceFile(f); e.target.value = ""; }} />
                {voiceFile ? (
                  <div className="intro-voice-row">
                    <Mic className="ic ic-14" /><span className="intro-voice-name" title={voiceLabel}>{voiceLabel}</span>
                    <button type="button" className="icon-btn" aria-label="Remove voice-over" onClick={() => setVoiceFile(null)}><X className="ic ic-12" /></button>
                  </div>
                ) : (
                  <button type="button" className="mini-btn wide" onClick={() => voiceInput.current?.click()}><Mic className="ic ic-12" />Add a title voice-over (optional)</button>
                )}
                <p className="panel-note">The voice plays only during the intro, separate from your film’s audio. Lines light up on the spoken words automatically.</p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
