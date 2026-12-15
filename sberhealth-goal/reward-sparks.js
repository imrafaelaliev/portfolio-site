// Figma layer centers as percentages of the 393 × 852 frame, then sprite sizes in CSS pixels.
const placements = [
  [7.566, 18.561, 18, 20],
  [35.943, 14.393, 14, 16.5],
  [45.102, 19.472, 10.5, 11.5],
  [62.693, 15.331, 19, 21.5],
  [76.335, 21.367, 11.5, 14],
  [92.805, 17.266, 23, 20],
  [12.352, 30.398, 12.5, 14.5],
  [85.655, 32.398, 16.5, 19],
  [7.264, 41.598, 10.5, 11.5],
  [92.578, 45.434, 19.5, 18],
  [13.939, 55.212, 14, 15],
  [84.976, 58.400, 14.5, 16],
  [11.179, 63.210, 29, 27],
  [75.053, 67.713, 14.5, 16.5],
  [27.277, 68.182, 12, 13.5],
  [89.161, 72.874, 14.5, 16],
];

const between = (min, max) => min + Math.random() * (max - min);

export function mountRewardSparks(container) {
  const sprites = placements.map(([x, y, width, height], index) => {
    const sprite = document.createElement("img");
    const number = String(index + 1).padStart(2, "0");
    sprite.className = "reward-spark";
    sprite.alt = "";
    sprite.src = new URL(`./assets/reward/particles/${number}.png`, import.meta.url);
    sprite.style.left = `${x}%`;
    sprite.style.top = `${y}%`;
    sprite.style.width = `${width}px`;
    sprite.style.height = `${height}px`;
    return sprite;
  });
  container.append(...sprites);

  let animations = [];

  return {
    start() {
      if (animations.length) return;

      animations = sprites.map(sprite => {
        const duration = between(4800, 8800);
        const sway = between(9, 22);
        const lift = between(13, 32);
        const keyframes = Array.from({ length: 5 }, () => {
          const x = between(-sway, sway).toFixed(1);
          const y = between(-lift, lift).toFixed(1);
          const angle = between(-34, 34).toFixed(1);
          const scale = between(0.82, 1.18).toFixed(2);
          return {
            transform: `translate(${x}px, ${y}px) rotate(${angle}deg) scale(${scale})`,
            opacity: between(0.62, 1),
            easing: "ease-in-out",
          };
        });
        return sprite.animate(keyframes, {
          duration,
          delay: -between(0, duration * 2),
          direction: "alternate",
          iterations: Infinity,
        });
      });
    },
    stop() {
      for (const animation of animations) animation.cancel();
      animations = [];
    },
  };
}
