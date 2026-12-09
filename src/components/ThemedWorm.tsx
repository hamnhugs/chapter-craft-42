import React, { useEffect, useState } from "react";
import BookWorm, { type BookWormHandle, type BookWormProps } from "@/components/BookWorm";
import { useTheme } from "@/context/ThemeContext";
import type { ThemeId } from "@/lib/themes";
import type { WormFxFactory } from "@/lib/sprite/wormFx";
import { WORM_FX } from "@/lib/sprite/fx";

/**
 * The worm, standing in the room it is in.
 *
 * `BookWorm` knows nothing about themes — Equilibrium draws its worm with that
 * same file, and the pocket screen wants it bare. This picks the theme's effect
 * (docs/worm-effects/README.md) and hands it over. Each effect is its own
 * chunk, like each room, so a reader only downloads the one they are standing
 * in; until it arrives the worm is simply the worm.
 */
const ThemedWorm = React.forwardRef<BookWormHandle, Omit<BookWormProps, "fx">>(function ThemedWorm(props, ref) {
  const { themeId } = useTheme();
  const [loaded, setLoaded] = useState<{ id: ThemeId; make: WormFxFactory } | null>(null);

  useEffect(() => {
    let on = true;
    WORM_FX[themeId]?.()
      .then((m) => {
        if (on) setLoaded({ id: themeId, make: m.default });
      })
      .catch(() => {
        // A chunk that fails to load costs the effect, never the worm.
      });
    return () => {
      on = false;
    };
  }, [themeId]);

  return <BookWorm ref={ref} {...props} fx={loaded?.id === themeId ? loaded.make : null} />;
});

export default ThemedWorm;
