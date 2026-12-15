import { WaveController } from "./vendor/distortion-waves/controller.js?v=5";
import { mountRewardMedal } from "./reward-medal.js?v=7";
import { mountRewardSparks } from "./reward-sparks.js";
import { createRewardSound } from "./reward-sound.js";

const recordingStage = document.querySelector(".recording-stage");
const phoneFrame = recordingStage.querySelector(".iphone-frame");

function fitRecordingFrame() {
  const scale = recordingStage.clientHeight * 0.91 / phoneFrame.offsetHeight;
  phoneFrame.style.setProperty("--phone-scale", scale);
}

fitRecordingFrame();
new ResizeObserver(fitRecordingFrame).observe(recordingStage);

const stage = document.querySelector(".goal-stage");
const screen = stage.querySelector(".goal-screen");
const reward = stage.querySelector(".reward-screen");
const backdrop = stage.querySelector(".reward-background");
const source = screen.querySelector("[data-wave-source]");
const sourceFrame = source.parentElement;
const medal = reward.querySelector(".reward-medal");
const soundReplay = document.querySelector(".sound-replay");
const sound = createRewardSound();
const track = screen.querySelector(".goal-progress-track");
const fill = track.querySelector(".goal-progress-fill");
const status = screen.querySelector(".goal-progress-status");
const initialValue = Number(track.getAttribute("aria-valuenow"));
const initialStatus = status.textContent;
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const sparks = mountRewardSparks(reward.querySelector(".reward-sparks"));
const introTimeScale = 1.35;
let stopIntroWave;
stage.style.setProperty("--intro-time-scale", introTimeScale);
mountRewardMedal(medal);

function syncSparks() {
  if (reward.hidden || motion.matches) sparks.stop();
  else sparks.start();
}

function finishIntro() {
  stopIntroWave?.();
  recordingStage.classList.add("recording-celebrating");
  screen.hidden = true;
  backdrop.hidden = false;
  backdrop.style.removeProperty("opacity");
  soundReplay.hidden = false;
}

function revealReward(wave) {
  const animate = !motion.matches;
  screen.inert = true;
  reward.hidden = false;

  if (animate) {
    const icon = sourceFrame.getBoundingClientRect();
    const target = medal.getBoundingClientRect();
    const scale = stage.getBoundingClientRect().width / stage.clientWidth;
    const offsetX = (icon.x + icon.width / 2 - target.x - target.width / 2) / scale;
    const offsetY = (icon.y + icon.height / 2 - target.y - target.height / 2) / scale;
    medal.style.setProperty("--medal-start-x", `${offsetX}px`);
    medal.style.setProperty("--medal-start-y", `${offsetY}px`);

    if (wave) {
      // The artwork fills the middle two thirds of its square. Land as the front reaches its lower edge.
      const artworkHalfHeight = target.height / (3 * scale);
      const landingRadius = Math.hypot(offsetX, offsetY - artworkHalfHeight);
      const landingProgress = wave.progressWhenRadiusReaches(landingRadius);
      const { progress, duration } = wave.debug;
      const flight = Math.max(0.18, (landingProgress - progress) * duration * introTimeScale);
      medal.style.setProperty("--medal-flight-duration", `${flight}s`);
    }

    reward.classList.add("reward-entering");
  } else {
    sound.play("medal");
    finishIntro();
  }

  reward.querySelector(".reward-title").focus({ preventScroll: true });
  syncSparks();
}

medal.addEventListener("animationend", event => {
  if (event.animationName === "reward-medal-in" && !reward.hidden) sound.play("medal");
});

function resetReward() {
  stopIntroWave?.();
  sound.stop();
  recordingStage.classList.remove("recording-wave-active", "recording-celebrating");
  backdrop.hidden = true;
  reward.hidden = true;
  reward.classList.remove("reward-entering");
  source.classList.remove("goal-source-leaving");
  screen.hidden = false;
  screen.style.removeProperty("opacity");
  screen.style.removeProperty("pointer-events");
  screen.removeAttribute("aria-hidden");
  screen.inert = false;
  syncSparks();
}

for (const button of reward.querySelectorAll("[data-dismiss-reward]")) {
  button.addEventListener("click", () => {
    resetReward();
    soundReplay.hidden = false;
    screen.querySelector("h1").focus({ preventScroll: true });
  });
}

soundReplay.addEventListener("click", async () => {
  soundReplay.disabled = true;
  const enabled = await sound.enable();
  soundReplay.disabled = false;
  if (!enabled) {
    soundReplay.textContent = "Звук недоступен";
    return;
  }

  soundReplay.textContent = "Повторить со звуком";
  soundReplay.hidden = true;
  resetReward();
  screen.scrollTop = 0;
  medal.style.removeProperty("--medal-flight-duration");
  reward.style.removeProperty("--reward-content-delay");
  track.setAttribute("aria-valuenow", initialValue);
  fill.style.width = `${initialValue}%`;
  status.textContent = initialStatus;
  void playIntro();
});

motion.addEventListener("change", () => {
  if (!reward.hidden && motion.matches) {
    reward.classList.remove("reward-entering");
    recordingStage.classList.remove("recording-wave-active");
    finishIntro();
  }
  syncSparks();
});

function animateGoalProgress() {
  const duration = 2500;
  let displayed = initialValue;
  let start;

  return new Promise(resolve => {
    function update(time) {
      start ??= time;
      const elapsed = motion.matches ? 1 : Math.min((time - start) / duration, 1);
      const eased = elapsed * elapsed * (3 - 2 * elapsed);
      const value = initialValue + (100 - initialValue) * eased;
      fill.style.width = `${value}%`;

      const percent = Math.floor(value);
      if (percent !== displayed) {
        displayed = percent;
        track.setAttribute("aria-valuenow", percent);
        status.textContent = percent === 100 ? "Цель достигнута · 100%" : `Прогресс · ${percent}%`;
      }

      if (elapsed < 1) requestAnimationFrame(update);
      else resolve();
    }

    requestAnimationFrame(update);
  });
}

async function playIntro() {
  await Promise.all([document.fonts.ready, animateGoalProgress()]);

  if (motion.matches) {
    revealReward();
    return;
  }

  const wave = new WaveController(stage, screen, backdrop);
  const medalDelayAfterLaunch = 0.12;
  const rewardContentStart = 0.42;
  let handoffFrame = 0;
  let revealed = false;

  function showRewardOnce(activeWave) {
    if (revealed) return;
    revealed = true;
    revealReward(activeWave);
  }

  stopIntroWave = () => {
    cancelAnimationFrame(handoffFrame);
    wave.destroy();
    stopIntroWave = undefined;
  };

  function waitForTransition() {
    const { progress, launchAt, clearAt, duration, running } = wave.debug;
    const timeline = duration * introTimeScale;
    const medalReady = (progress - launchAt) * timeline >= medalDelayAfterLaunch;
    if (medalReady && (motion.matches || getComputedStyle(source).opacity === "0")) {
      const contentDelay = Math.max(0, (clearAt * rewardContentStart - progress) * timeline);
      reward.style.setProperty("--reward-content-delay", `${contentDelay}s`);
      showRewardOnce(wave);
    } else if (running) {
      handoffFrame = requestAnimationFrame(waitForTransition);
    }
  }

  const paletteStyles = getComputedStyle(recordingStage);
  const [green, spring, solar, arctic, blue] = ["green", "spring", "solar", "arctic", "blue"]
    .map(color => paletteStyles.getPropertyValue(`--sber-${color}`).trim().split(/\s+/).map(Number));

  wave.update({
    source: sourceFrame,
    type: "center",
    palette: {
      colors: [arctic, blue, arctic, green, spring, solar, spring, green],
      ahead: green,
      behind: arctic,
    },
    waveStyle: { anticipation: 0.5 },
    prewarm: false,
    resolution: Math.min(devicePixelRatio, 1.5),
    onFinish: () => {
      showRewardOnce();
      finishIntro();
    },
  });

  backdrop.hidden = false;
  await wave.prepare();

  if (motion.matches || !wave.debug.webgl) {
    showRewardOnce();
    finishIntro();
    return;
  }

  wave.play({ durationScale: introTimeScale });
  const { launchAt, duration } = wave.debug;
  const timeToLaunch = launchAt * duration * introTimeScale;
  recordingStage.style.setProperty("--recording-wave-launch", `${timeToLaunch}s`);
  sound.play("gather");
  sound.play("wave", timeToLaunch);
  recordingStage.classList.add("recording-wave-active");
  source.classList.add("goal-source-leaving");
  handoffFrame = requestAnimationFrame(waitForTransition);
}

void playIntro();
