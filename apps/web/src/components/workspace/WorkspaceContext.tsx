"use client";

import type { CreateProject, Project, RecentList, Workspace } from "@design-studio/workspace";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as api from "@/lib/api";

export type RecentItem = RecentList["recent"][number];

export type LoadState =
	| { state: "loading" }
	| { state: "ready" }
	/** The local server can't be reached. */
	| { state: "offline"; message: string }
	| { state: "error"; message: string };

/** Dialogs the shell hosts above its pages. */
export type ShellDialog =
	/** `prompt` prefills the first prompt of a website or web app. */
	| { kind: "new-design"; formatId: string | null; prompt?: string }
	| { kind: "rename-project"; project: Project }
	| { kind: "delete-project"; project: Project }
	| { kind: "new-workspace" }
	| { kind: "rename-workspace"; workspace: Workspace }
	| { kind: "palette" };

interface WorkspaceData {
	load: LoadState;
	workspaces: Workspace[];
	/** The current workspace (null until loaded). */
	workspace: Workspace | null;
	/** Projects of the current workspace, newest first. */
	projects: Project[];
	/** Recently opened projects across workspaces, newest first. */
	recent: RecentItem[];
	reload(): Promise<void>;
	switchWorkspace(id: string): Promise<void>;
	createWorkspace(name: string): Promise<void>;
	renameWorkspace(id: string, name: string): Promise<void>;
	createProject(body: CreateProject): Promise<Project>;
	renameProject(project: Project, name: string): Promise<void>;
	duplicateProject(project: Project): Promise<void>;
	deleteProject(project: Project): Promise<void>;
	dialog: ShellDialog | null;
	openDialog(dialog: ShellDialog): void;
	closeDialog(): void;
	/** A short message at the bottom of the page (e.g. a failed action). */
	notice: string | null;
	notify(message: string | null): void;
}

const WorkspaceContext = createContext<WorkspaceData | null>(null);

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Loads the current workspace (its projects, the recent list) and owns every workspace/project action of the shell. */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
	const [load, setLoad] = useState<LoadState>({ state: "loading" });
	const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
	const [projects, setProjects] = useState<Project[]>([]);
	const [recent, setRecent] = useState<RecentItem[]>([]);
	const [dialog, setDialog] = useState<ShellDialog | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	// Drops responses of superseded loads (fast workspace switches, focus refreshes).
	const loadId = useRef(0);

	const reload = useCallback(async () => {
		const id = ++loadId.current;
		try {
			const list = await api.listWorkspaces();
			const current = list.find((w) => w.current) ?? list[0];
			const [nextProjects, nextRecent] = await Promise.all([current ? api.listProjects(current.id) : [], api.listRecent()]);
			if (id !== loadId.current) return;
			setWorkspaces(list);
			setProjects(nextProjects);
			setRecent(nextRecent);
			setLoad({ state: "ready" });
		} catch (err) {
			if (id !== loadId.current) return;
			setLoad(
				err instanceof api.ApiRequestError && err.code === "offline"
					? { state: "offline", message: err.message }
					: { state: "error", message: errorMessage(err) },
			);
		}
	}, []);

	useEffect(() => {
		void reload();
		// Another tab (the editor) changes projects: refresh when the user comes back.
		const onVisible = () => {
			if (document.visibilityState === "visible") void reload();
		};
		document.addEventListener("visibilitychange", onVisible);
		return () => document.removeEventListener("visibilitychange", onVisible);
	}, [reload]);

	const workspace = workspaces.find((w) => w.current) ?? workspaces[0] ?? null;
	const workspaceId = workspace?.id ?? null;

	const value = useMemo<WorkspaceData>(
		() => ({
			load,
			workspaces,
			workspace,
			projects,
			recent,
			reload,
			async switchWorkspace(id) {
				await api.openWorkspace(id);
				await reload();
			},
			async createWorkspace(name) {
				const created = await api.createWorkspace(name);
				await api.openWorkspace(created.id);
				await reload();
			},
			async renameWorkspace(id, name) {
				const renamed = await api.renameWorkspace(id, name);
				setWorkspaces((list) => list.map((w) => (w.id === renamed.id ? renamed : w)));
				setRecent((list) => list.map((r) => (r.project.workspaceId === renamed.id ? { ...r, workspaceName: renamed.name } : r)));
			},
			async createProject(body) {
				if (!workspaceId) throw new Error("No workspace is open.");
				const created = await api.createProject(workspaceId, body);
				setProjects((list) => [created, ...list]);
				return created;
			},
			async renameProject(project, name) {
				const next = await api.renameProject(project.workspaceId, project.id, name);
				const same = (p: Project) => p.workspaceId === next.workspaceId && p.id === next.id;
				setProjects((list) => list.map((p) => (same(p) ? next : p)));
				setRecent((list) => list.map((r) => (same(r.project) ? { ...r, project: next } : r)));
			},
			async duplicateProject(project) {
				const copy = await api.duplicateProject(project.workspaceId, project.id);
				setProjects((list) => [copy, ...list]);
			},
			async deleteProject(project) {
				await api.deleteProject(project.workspaceId, project.id);
				const gone = (p: Project) => p.workspaceId === project.workspaceId && p.id === project.id;
				setProjects((list) => list.filter((p) => !gone(p)));
				setRecent((list) => list.filter((r) => !gone(r.project)));
			},
			dialog,
			openDialog: setDialog,
			closeDialog: () => setDialog(null),
			notice,
			notify: setNotice,
		}),
		[load, workspaces, workspace, workspaceId, projects, recent, reload, dialog, notice],
	);

	return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceData {
	const data = useContext(WorkspaceContext);
	if (!data) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
	return data;
}
