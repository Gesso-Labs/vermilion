"use client";

import type { AgentSnapshot, StudioApi } from "@design-studio/editor-engine";
import { motion } from "motion/react";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { focusRoving, rovingIndex } from "../ui/modal";
import { EFFORTS, type Effort, effortLevels, effortOf, groupByProvider, type ModelInfo, recommendedModel, sameModel } from "./agentModel";
import "./agent.css";

interface ControlProps {
	studio: StudioApi;
	snapshot: AgentSnapshot;
	labelledBy: string;
}

/** Searchable, provider-grouped model list of the running agent; selecting calls setModel right away. */
export function ModelPicker({ studio, snapshot, labelledBy }: ControlProps) {
	const [query, setQuery] = useState("");
	const listRef = useRef<HTMLDivElement>(null);
	// Show the running model when the list opens (it may sit far down a long list).
	useEffect(() => {
		const list = listRef.current;
		const selected = list?.querySelector<HTMLElement>('[aria-selected="true"]');
		if (list && selected) list.scrollTop = selected.offsetTop - (list.clientHeight - selected.offsetHeight) / 2;
	}, []);
	const searchId = useId();
	const dotId = useId();
	const { models, model, agent } = snapshot;
	const recommended = useMemo(() => recommendedModel(models), [models]);
	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return models;
		return models.filter((m) => `${m.name} ${m.id} ${m.provider}`.toLowerCase().includes(q));
	}, [models, query]);
	const groups = useMemo(() => groupByProvider(filtered), [filtered]);
	const flat = useMemo(() => groups.flatMap((g) => g.models), [groups]);

	if (snapshot.connection !== "online" || !agent) {
		return (
			<div className="vm-empty">
				<p className="vm-detail-text">Choose an agent first; its models show up here.</p>
			</div>
		);
	}
	if (snapshot.pending === "agent") {
		return (
			<div className="vm-model-list is-loading" aria-busy="true">
				<span className="vm-sr-only">Starting the agent…</span>
				{[0, 1, 2, 3].map((i) => (
					<span key={i} className="vm-skeleton" style={{ animationDelay: `${i * 90}ms` }} />
				))}
			</div>
		);
	}
	if (models.length === 0) {
		return (
			<div className="vm-empty">
				<div>
					<p className="vm-notice-title">{agent.name} didn't report any models</p>
					<p className="vm-detail-text">Log in to a model provider in the agent (for omp: run omp, then /login), then check again.</p>
				</div>
				<button type="button" className="vm-btn is-secondary is-small" onClick={() => studio.agent.refresh()}>
					Check again
				</button>
			</div>
		);
	}

	const select = (m: ModelInfo) => {
		if (!sameModel(m, model)) studio.agent.setModel(m.provider, m.id);
	};
	const selectedIndex = flat.findIndex((m) => sameModel(m, model));
	const tabIndexOf = Math.max(selectedIndex, 0);
	const current = models.find((m) => sameModel(m, model));

	const onOptionKey = (e: KeyboardEvent<HTMLDivElement>, index: number) => {
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			e.stopPropagation();
			select(flat[index]);
			return;
		}
		const next = rovingIndex(e, index, flat.length);
		if (next === null || e.key === "ArrowLeft" || e.key === "ArrowRight") return;
		e.preventDefault();
		focusRoving(listRef.current, next);
	};

	let index = -1;
	return (
		<div className="vm-models">
			{models.length > 6 && (
				<div>
					<label htmlFor={searchId} className="vm-sr-only">
						Search models
					</label>
					<input
						id={searchId}
						className="vm-search-input"
						type="search"
						placeholder={`Search ${models.length} models`}
						autoComplete="off"
						spellCheck={false}
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && flat[0]) {
								e.preventDefault();
								e.stopPropagation();
								select(flat[0]);
							} else if (e.key === "ArrowDown" && flat.length > 0) {
								e.preventDefault();
								focusRoving(listRef.current, 0);
							}
						}}
					/>
				</div>
			)}
			<div ref={listRef} className="vm-model-list" role="listbox" aria-labelledby={labelledBy}>
				{groups.length === 0 && <p className="vm-detail-text vm-model-none">No models match “{query}”.</p>}
				{groups.map((g) => (
					<fieldset key={g.provider} aria-label={g.provider} className="vm-model-group">
						<div className="vm-model-provider" aria-hidden="true">
							{g.provider}
						</div>
						{g.models.map((m) => {
							index++;
							const i = index;
							const isSelected = sameModel(m, model);
							const isRecommended = !!recommended && sameModel(m, recommended);
							return (
								<div
									key={`${m.provider}/${m.id}`}
									role="option"
									aria-selected={isSelected}
									tabIndex={i === tabIndexOf ? 0 : -1}
									data-roving=""
									data-model={m.id}
									className="vm-model"
									onClick={() => select(m)}
									onKeyDown={(e) => onOptionKey(e, i)}
								>
									<span className="vm-radio" aria-hidden="true">
										{isSelected && <motion.span layoutId={dotId} className="vm-radio-dot" transition={{ duration: 0.12 }} />}
									</span>
									<span className="vm-model-text">
										<span className="vm-model-name" title={m.name}>
											{m.name}
										</span>
										<span className="vm-model-id" title={m.id}>
											{m.id}
										</span>
									</span>
									<span className="vm-model-badges">
										{isRecommended && <span className="vm-tag is-accent">Recommended</span>}
										{m.vision ? (
											<span className="vm-tag" title="Sees images, so it can check its own renders">
												Vision
											</span>
										) : (
											<span className="vm-tag is-faint" title="Can't see images">
												Text only
											</span>
										)}
									</span>
								</div>
							);
						})}
					</fieldset>
				))}
			</div>
			{current && !current.vision && (
				<p className="vm-inline-warn">
					This model can't see images, so it can't check its own renders. Pick a vision model for the best results.
				</p>
			)}
		</div>
	);
}

/** Fast / Balanced / Best, mapped onto the agent's thinking levels; changes apply immediately. */
export function EffortControl({ studio, snapshot, labelledBy }: ControlProps) {
	const indicatorId = useId();
	const name = useId();
	const [prefer, setPrefer] = useState<Effort | null>(null);
	const levels = snapshot.agent ? effortLevels(snapshot.thinkingLevels) : null;
	const current = effortOf(snapshot.thinkingLevels, snapshot.thinking, prefer);
	const disabled = !levels || snapshot.pending === "agent";

	const choose = (effort: Effort) => {
		if (!levels) return;
		setPrefer(effort);
		if (levels[effort] !== snapshot.thinking) studio.agent.setThinking(levels[effort]);
	};

	return (
		<div className="vm-effort-wrap">
			<fieldset aria-labelledby={labelledBy} disabled={disabled} className="vm-segmented">
				{EFFORTS.map((effort) => {
					const checked = current === effort.id;
					return (
						<label key={effort.id} className="vm-segment" data-effort={effort.id} data-checked={checked || undefined}>
							<input
								type="radio"
								className="vm-sr-only"
								name={name}
								value={effort.id}
								checked={checked}
								onChange={() => choose(effort.id)}
							/>
							{checked && (
								<motion.span
									layoutId={indicatorId}
									className="vm-segment-indicator"
									aria-hidden="true"
									transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
								/>
							)}
							<span className="vm-segment-label">{effort.label}</span>
							<span className="vm-segment-hint">{levels ? `${effort.hint} · ${levels[effort.id]}` : effort.hint}</span>
						</label>
					);
				})}
			</fieldset>
			{snapshot.agent && !levels && <p className="vm-hint">This agent doesn't offer thinking levels; it always answers directly.</p>}
			{levels && !current && snapshot.thinking && (
				<p className="vm-hint">Currently set to “{snapshot.thinking}” in the agent. Pick one to change it.</p>
			)}
		</div>
	);
}
