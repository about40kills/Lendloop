/// <reference types="vite/client" />
// All Convex function modules for convex-test (paths relative to this file).
// Vite 8 does not support extglob, so list includes/excludes explicitly.
export const modules = import.meta.glob([
  "../../convex/**/*.ts",
  "../../convex/**/*.js",
  "!../../convex/**/*.d.ts",
]);
