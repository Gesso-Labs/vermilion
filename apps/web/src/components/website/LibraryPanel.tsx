"use client";

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { ApiRequestError, type LibrarySkill, listLibrary } from "@/lib/api";
import { CloseIcon } from "../ui/icons";

/** Category ids of the library, in the order the server lists them, with their labels. */
const CATEGORIES: readonly { id: string; label: string }[] = [
	{ id: "all", label: "All" },
	{ id: "scroll", label: "Scroll" },
	{ id: "text", label: "Text" },
	{ id: "interaction", label: "Interaction" },
	{ id: "media", label: "Media" },
	{ id: "3d", label: "3D" },
	{ id: "transition", label: "Transitions" },
	{ id: "art-direction", label: "Art direction" },
];

/** Which skills have a preview clip and a still in public/library (written by scripts/verify-skills.ts). */
const LibraryMedia = z.object({ clips: z.array(z.string()).catch([]), stills: z.array(z.string()).catch([]) });
type LibraryMedia = z.infer<typeof LibraryMedia>;

interface LibraryPanelProps {
	onClose(): void;
	/** Puts the skill's prompt in the agent's composer. */
	onAdd(skill: LibrarySkill): void;
}

/** The skill library in the website editor: what the agent can add to the site, with a preview of each skill. */
export function LibraryPanel({ onClose, onAdd }: LibraryPanelProps) {
	const [skills, setSkills] = useState<LibrarySkill[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [media, setMedia] = useState<LibraryMedia>({ clips: [], stills: [] });
	const [category, setCategory] = useState("all");

	useEffect(() => {
		let live = true;
		listLibrary().then(
			(list) => live && setSkills(list),
			(err: unknown) => live && setError(err instanceof ApiRequestError ? err.message : "Couldn't load the library."),
		);
		fetch("/library/media.json")
			.then((res) => (res.ok ? res.json() : null))
			.then((data: unknown) => {
				const parsed = LibraryMedia.safeParse(data);
				if (live && parsed.success) setMedia(parsed.data);
			})
			.catch(() => {});
		return () => {
			live = false;
		};
	}, []);

	// Escape closes it, like the other overlays.
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
			e.preventDefault();
			onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);

	const shown = useMemo(() => (skills ?? []).filter((s) => category === "all" || s.category === category), [skills, category]);
	const present = useMemo(() => new Set((skills ?? []).map((s) => s.category)), [skills]);

	return (
		<motion.section
			className="site-library"
			aria-labelledby="site-library-title"
			data-testid="library"
			initial={{ opacity: 0, y: 8 }}
			animate={{ opacity: 1, y: 0 }}
			exit={{ opacity: 0, y: 8 }}
			transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
		>
			<header className="site-library-head">
				<h2 id="site-library-title" className="site-library-title">
					Library
				</h2>
				<p className="site-library-intro">Tested motion, scroll and 3D pieces the agent adapts to your site.</p>
				<span className="site-library-spacer" />
				<button type="button" className="icon-btn" aria-label="Close the library" title="Close  Esc" onClick={onClose}>
					<CloseIcon size={16} />
				</button>
			</header>
			<div className="site-library-filters" role="tablist" aria-label="Categories">
				{CATEGORIES.filter((c) => c.id === "all" || present.has(c.id)).map((c) => (
					<button
						key={c.id}
						type="button"
						role="tab"
						aria-selected={category === c.id}
						className="site-library-filter"
						onClick={() => setCategory(c.id)}
					>
						{c.label}
					</button>
				))}
			</div>
			<div className="site-library-body">
				{error ? (
					<p className="site-library-note">{error}</p>
				) : !skills ? (
					<p className="site-library-note">Loading the library…</p>
				) : (
					<ul className="site-library-grid">
						{shown.map((skill) => (
							<li key={skill.id} className="site-library-card">
								<SkillPreview skill={skill} clip={media.clips.includes(skill.id)} still={media.stills.includes(skill.id)} />
								<div className="site-library-card-body">
									<h3 className="site-library-card-title">{skill.title}</h3>
									<p className="site-library-card-summary">{skill.summary}</p>
									<p className="site-library-card-meta">{skill.files.length ? [...skill.packages].join(", ") || "No packages" : "Guide"}</p>
								</div>
								<button type="button" className="btn small site-library-add" onClick={() => onAdd(skill)}>
									Add to site
								</button>
							</li>
						))}
					</ul>
				)}
			</div>
		</motion.section>
	);
}

/** The skill's looping clip (played only while on screen), its still under reduced motion, or its title for guides. */
function SkillPreview({ skill, clip, still }: { skill: LibrarySkill; clip: boolean; still: boolean }) {
	const reduce = useReducedMotion();
	const video = useRef<HTMLVideoElement>(null);
	const [near, setNear] = useState(false);

	useEffect(() => {
		const el = video.current;
		if (!el) return;
		const io = new IntersectionObserver(([entry]) => {
			if (!entry) return;
			if (entry.isIntersecting) {
				setNear(true);
				void el.play().catch(() => {});
			} else el.pause();
		});
		io.observe(el);
		return () => io.disconnect();
	}, []);

	const poster = still ? `/library/${skill.id}.jpg` : undefined;
	if (clip && !reduce) {
		return (
			<video
				ref={video}
				className="site-library-media"
				src={near ? `/library/${skill.id}.mp4` : undefined}
				poster={poster}
				muted
				loop
				playsInline
				preload="none"
			/>
		);
	}
	if (poster) {
		// biome-ignore lint/performance/noImgElement: a small static preview still; Next.js image optimisation adds nothing
		return <img className="site-library-media" src={poster} alt="" loading="lazy" decoding="async" />;
	}
	return (
		<div className="site-library-media site-library-media-text" aria-hidden="true">
			{skill.title}
		</div>
	);
}
