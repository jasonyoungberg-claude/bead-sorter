// The only globals core/ may use: they exist in browsers and in Node alike. core/ sees no DOM or Node types otherwise.
declare class TextEncoder { encode(input?: string): Uint8Array<ArrayBuffer>; }
declare class TextDecoder { decode(input?: ArrayBuffer | ArrayBufferView): string; }
declare function atob(data: string): string;
