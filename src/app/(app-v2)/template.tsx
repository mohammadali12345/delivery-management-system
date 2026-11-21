"use client";

import { motion, useReducedMotion } from "motion/react";

/** The one entrance per page: 180 ms fade and 4 px rise. Static under reduced motion. */
export default function Template({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotion();
  if (reduce) return <>{children}</>;
  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}>
      {children}
    </motion.div>
  );
}
