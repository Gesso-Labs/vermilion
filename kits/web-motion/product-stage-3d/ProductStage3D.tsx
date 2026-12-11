"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { ProductSceneProps } from "./ProductScene";

// three.js never runs on the server and only loads once the stage is near the viewport.
const ProductScene = dynamic(() => import("./ProductScene").then((m) => m.ProductScene), { ssr: false });

export interface ProductStage3DProps extends Omit<ProductSceneProps, "active" | "onReady"> {
	/** Shown on the server, while three.js loads, and instead of the 3D stage without WebGL: a product photo. */
	fallback: ReactNode;
	className?: string;
	/** Accessible description of the product (the canvas itself is decorative). */
	label: string;
}

function hasWebGL(): boolean {
	try {
		return document.createElement("canvas").getContext("webgl2") !== null;
	} catch {
		return false;
	}
}

/**
 * A 3D product stage (React Three Fiber): a procedural glass bottle with refracting liquid, or your GLTF model, lit by
 * a soft studio environment built in code (no HDR download), tilting toward the pointer and turning with the scroll.
 * Lazy: three.js loads when the stage comes within one viewport, renders only while visible, and the `fallback`
 * shows before that and wherever WebGL is missing.
 */
export function ProductStage3D({ fallback, className = "", label, ...scene }: ProductStage3DProps) {
	const host = useRef<HTMLDivElement>(null);
	const [near, setNear] = useState(false);
	const [visible, setVisible] = useState(false);
	const [webgl, setWebgl] = useState(true);
	const [ready, setReady] = useState(false);

	useEffect(() => {
		setWebgl(hasWebGL());
		const el = host.current;
		if (!el) return;
		const preload = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), { rootMargin: "100% 0px" });
		const onScreen = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? false));
		preload.observe(el);
		onScreen.observe(el);
		return () => {
			preload.disconnect();
			onScreen.disconnect();
		};
	}, []);

	return (
		<div ref={host} role="img" aria-label={label} className={`relative ${className}`}>
			<div className={`absolute inset-0 transition-opacity duration-700 ${ready && webgl ? "opacity-0" : "opacity-100"}`}>{fallback}</div>
			{near && webgl && (
				<div className={`absolute inset-0 transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"}`} aria-hidden="true">
					<ProductScene {...scene} active={visible} onReady={() => setReady(true)} />
				</div>
			)}
		</div>
	);
}
