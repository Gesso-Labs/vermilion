"use client";

import { Center, Environment, Lightformer, MeshTransmissionMaterial, useGLTF } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { type ReactNode, Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

export interface ProductSceneProps {
	/** URL of a .glb/.gltf model under public/ (e.g. "/models/bottle.glb"). Without it, a procedural glass bottle. */
	model?: string;
	/** Procedural bottle: the liquid's colour. Default "#e2531b". */
	liquidColor?: string;
	/** Procedural bottle: the label's text. Default "SOLAR". */
	labelText?: string;
	/** Procedural bottle: label ink and paper colours. Default "#e6c254" on "#14120b". */
	labelColors?: [ink: string, paper: string];
	/** Procedural bottle: cap colour. Default "#a50f17". */
	capColor?: string;
	/**
	 * A giant word drawn behind the product inside the 3D scene, so the glass visibly refracts it (DOM text behind a
	 * canvas can't be refracted). Leave it out for a transparent canvas over your own background.
	 */
	backdropText?: string;
	/** Backdrop colours: [text, background]. Default ["#e6c254", "#14120b"]. */
	backdropColors?: [text: string, background: string];
	/** CSS font family for the label and backdrop (a loaded web font, e.g. var(--font-display) resolved). Default "Impact, sans-serif". */
	fontFamily?: string;
	/** Radians the product turns per viewport scrolled (0 = no scroll link). Default 1.5. */
	scrollSpin?: number;
	/** Slow idle turn, radians per second. Default 0.15. */
	idleSpin?: number;
	/** Pointer tilt strength in radians. Default 0.25. */
	tilt?: number;
	/** Resting rotation [x, y, z] in radians. Default [0, 0, -0.12]. */
	rotation?: [number, number, number];
	/** Render frames (false pauses the loop: off-screen). Default true. */
	active?: boolean;
	/** Called once the first frame with the product has rendered. */
	onReady?: () => void;
}

/** The bottle's outline (radius by height), turned into a solid of revolution. */
const PROFILE: [number, number][] = [
	[0.01, 0],
	[0.36, 0.01],
	[0.44, 0.06],
	[0.46, 0.15],
	[0.46, 1.5],
	[0.43, 1.66],
	[0.34, 1.86],
	[0.2, 2.06],
	[0.17, 2.3],
	[0.17, 2.62],
];
const HEIGHT = 2.62;

/** Read once: this module only runs in the browser (ProductStage3D loads it with ssr: false). */
function useMediaQuery(query: string): boolean {
	return useMemo(() => window.matchMedia(query).matches, [query]);
}

function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	if (ctx) draw(ctx);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = 4;
	return texture;
}

function Backdrop({ text, colors, fontFamily }: { text: string; colors: [string, string]; fontFamily: string }) {
	const { viewport, camera } = useThree();
	const size = viewport.getCurrentViewport(camera, [0, 0, -3]);
	const texture = useMemo(() => {
		const draw = (ctx: CanvasRenderingContext2D) => {
			const { width, height } = ctx.canvas;
			ctx.fillStyle = colors[1];
			ctx.fillRect(0, 0, width, height);
			ctx.fillStyle = colors[0];
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.font = `${height * 0.42}px ${fontFamily}`;
			const scale = Math.min(1, (width * 0.92) / ctx.measureText(text).width);
			ctx.font = `${height * 0.42 * scale}px ${fontFamily}`;
			ctx.fillText(text, width / 2, height / 2);
		};
		const t = canvasTexture(2048, Math.round((2048 * size.height) / size.width), draw);
		// Web fonts may still be loading: redraw once they are.
		void document.fonts.ready.then(() => {
			const ctx = t.image instanceof HTMLCanvasElement ? t.image.getContext("2d") : null;
			if (!ctx) return;
			draw(ctx);
			t.needsUpdate = true;
		});
		return t;
	}, [text, colors, fontFamily, size.width, size.height]);
	useEffect(() => () => texture.dispose(), [texture]);
	return (
		<mesh position={[0, 0, -3]}>
			<planeGeometry args={[size.width, size.height]} />
			<meshBasicMaterial map={texture} toneMapped={false} />
		</mesh>
	);
}

interface BottleProps {
	liquidColor: string;
	labelText: string;
	labelColors: [string, string];
	capColor: string;
	fontFamily: string;
	mobile: boolean;
}

function Bottle({ liquidColor, labelText, labelColors, capColor, fontFamily, mobile }: BottleProps) {
	const glass = useMemo(
		() =>
			new THREE.LatheGeometry(
				PROFILE.map(([r, y]) => new THREE.Vector2(r, y)),
				96,
			),
		[],
	);
	const liquid = useMemo(
		() =>
			new THREE.LatheGeometry(
				PROFILE.filter(([, y]) => y < 2.1).map(([r, y]) => new THREE.Vector2(Math.max(0.005, r - 0.035), Math.max(0.04, y))),
				96,
			),
		[],
	);
	const label = useMemo(
		() =>
			canvasTexture(2048, 640, (ctx) => {
				ctx.fillStyle = labelColors[1];
				ctx.fillRect(0, 0, 2048, 640);
				ctx.fillStyle = labelColors[0];
				ctx.textAlign = "center";
				ctx.textBaseline = "middle";
				ctx.font = `300px ${fontFamily}`;
				ctx.fillText(labelText, 1024, 340);
			}),
		[labelText, labelColors, fontFamily],
	);
	useEffect(
		() => () => {
			glass.dispose();
			liquid.dispose();
			label.dispose();
		},
		[glass, liquid, label],
	);
	const liquidTint = useMemo(() => new THREE.Color(liquidColor), [liquidColor]);
	return (
		<group position={[0, -HEIGHT / 2, 0]}>
			<mesh geometry={glass}>
				<MeshTransmissionMaterial
					transmission={1}
					thickness={0.35}
					roughness={0.04}
					ior={1.5}
					chromaticAberration={0.04}
					anisotropicBlur={0.1}
					distortion={0.08}
					distortionScale={0.3}
					samples={mobile ? 4 : 8}
					resolution={mobile ? 512 : 1024}
					backside
					backsideThickness={0.2}
				/>
			</mesh>
			<mesh geometry={liquid}>
				<MeshTransmissionMaterial
					transmission={0.96}
					thickness={1.2}
					roughness={0.08}
					ior={1.38}
					color={liquidTint}
					attenuationColor={liquidTint}
					attenuationDistance={2.2}
					samples={mobile ? 3 : 6}
					resolution={mobile ? 512 : 1024}
				/>
			</mesh>
			<mesh position={[0, 0.82, 0]}>
				<cylinderGeometry args={[0.468, 0.468, 0.72, 96, 1, true, -Math.PI * 0.7, Math.PI * 1.4]} />
				<meshStandardMaterial map={label} roughness={0.5} side={THREE.DoubleSide} />
			</mesh>
			<mesh position={[0, HEIGHT + 0.14, 0]}>
				<cylinderGeometry args={[0.2, 0.2, 0.32, 48]} />
				<meshPhysicalMaterial color={capColor} roughness={0.3} clearcoat={1} clearcoatRoughness={0.12} />
			</mesh>
		</group>
	);
}

function Model({ url }: { url: string }) {
	const { scene } = useGLTF(url);
	return (
		<Center>
			<primitive object={scene} />
		</Center>
	);
}

interface RigProps {
	children: ReactNode;
	scrollSpin: number;
	idleSpin: number;
	tilt: number;
	rotation: [number, number, number];
	onReady?: () => void;
}

/** Turns its children with the scroll, an idle spin and the pointer, eased every frame. */
function Rig({ children, scrollSpin, idleSpin, tilt, rotation, onReady }: RigProps) {
	const group = useRef<THREE.Group>(null);
	const pointer = useRef({ x: 0, y: 0 });
	const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
	const spin = useRef(0);
	const announced = useRef(false);

	useEffect(() => {
		// The canvas may sit under the page's DOM: track the pointer on the window, not on the canvas.
		const move = (e: PointerEvent) => {
			pointer.current = { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 };
		};
		window.addEventListener("pointermove", move, { passive: true });
		return () => window.removeEventListener("pointermove", move);
	}, []);

	useFrame((_, delta) => {
		const g = group.current;
		if (!g) return;
		if (!announced.current) {
			announced.current = true;
			onReady?.();
		}
		const dt = Math.min(delta, 0.1);
		if (!reduce) spin.current += idleSpin * dt;
		const scrolled = reduce ? 0 : (window.scrollY / window.innerHeight) * scrollSpin;
		const targetY = rotation[1] + spin.current + scrolled + (reduce ? 0 : pointer.current.x * tilt);
		const targetX = rotation[0] + (reduce ? 0 : pointer.current.y * tilt * 0.5);
		const ease = 1 - Math.exp(-dt * 6);
		g.rotation.y += (targetY - g.rotation.y) * ease;
		g.rotation.x += (targetX - g.rotation.x) * ease;
		g.rotation.z = rotation[2];
	});

	return <group ref={group}>{children}</group>;
}

/** The R3F canvas of ProductStage3D: load it through ProductStage3D (lazy, with a fallback), not directly. */
export function ProductScene({
	model,
	liquidColor = "#e2531b",
	labelText = "SOLAR",
	labelColors = ["#e6c254", "#14120b"],
	capColor = "#a50f17",
	backdropText,
	backdropColors = ["#e6c254", "#14120b"],
	fontFamily = "Impact, sans-serif",
	scrollSpin = 1.5,
	idleSpin = 0.15,
	tilt = 0.25,
	rotation = [0, 0, -0.12],
	active = true,
	onReady,
}: ProductSceneProps) {
	const mobile = useMediaQuery("(max-width: 767px)");
	return (
		<Canvas
			frameloop={active ? "always" : "never"}
			dpr={[1, mobile ? 1.5 : 2]}
			camera={{ position: [0, 0, 6], fov: 32 }}
			gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
		>
			<Suspense fallback={null}>
				{backdropText && <Backdrop text={backdropText} colors={backdropColors} fontFamily={fontFamily} />}
				<Rig scrollSpin={scrollSpin} idleSpin={idleSpin} tilt={tilt} rotation={rotation} onReady={onReady}>
					{model ? (
						<Model url={model} />
					) : (
						<Bottle
							liquidColor={liquidColor}
							labelText={labelText}
							labelColors={labelColors}
							capColor={capColor}
							fontFamily={fontFamily}
							mobile={mobile}
						/>
					)}
				</Rig>
				{/* A studio environment built from light panels: reflections without downloading an HDR. */}
				<Environment resolution={256}>
					<Lightformer intensity={3} position={[0, 4, 2]} scale={[8, 2, 1]} rotation-x={Math.PI / 2} />
					<Lightformer intensity={2} position={[-5, 1, 1]} scale={[2, 6, 1]} rotation-y={Math.PI / 2} />
					<Lightformer intensity={2} position={[5, 0, 1]} scale={[2, 6, 1]} rotation-y={-Math.PI / 2} />
					<Lightformer form="ring" intensity={4} position={[2, 2, 4]} scale={1.5} />
				</Environment>
				<directionalLight position={[-3, 5, 4]} intensity={1.6} />
				<ambientLight intensity={0.3} />
			</Suspense>
		</Canvas>
	);
}
