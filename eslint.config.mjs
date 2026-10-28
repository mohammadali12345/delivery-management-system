import next from "eslint-config-next";

const config = [
  { ignores: ["src/generated/**", ".next/**", ".data/**", "node_modules/**", "next-env.d.ts"] },
  ...next,
];

export default config;
