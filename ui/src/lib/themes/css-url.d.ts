declare module '*.css?url' {
	const url: string;
	export default url;
}

declare module '*.css?raw' {
	const src: string;
	export default src;
}

declare module '*.js?raw' {
	const src: string;
	export default src;
}
