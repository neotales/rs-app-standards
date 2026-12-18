/**
 * Typings for Vite `?worker` module imports (Monaco web workers).
 */
declare module '*?worker' {
	const WorkerConstructor: {
		new (options?: { name?: string }): Worker;
	};
	export default WorkerConstructor;
}
