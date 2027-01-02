// The opening animation: scattered shifts are tidied into one R, the R lights up
// like a lamp and moves into the header. A tiny script in index.html decides if
// it plays. This file loads on its own ("async"), so the app never waits for it.
{
  const splash = document.getElementById("splash");
  const logo = document.getElementById("logo");
  const PIECES = ["stem", "top", "bowl", "leg"];
  // In the units of the SVG
  const FROM = {
    stem: "translate(-62px,58px) rotate(-64deg)", top: "translate(-46px,-66px) rotate(38deg)",
    bowl: "translate(56px,-52px) rotate(-52deg)", leg: "translate(34px,62px) rotate(70deg)",
  };
  const ORIGIN = { stem: "60px 90px", top: "108px 53px", bowl: "108px 89px", leg: "105px 126px" };
  const LATEST_START = 1300; // later than this, style.css would cut it off halfway

  const running = [];
  let isDone = false;

  const play = (node, frames, options) => {
    const animation = node.animate(frames, { fill: "both", ...options });
    running.push(animation);
    return animation.finished; // fails if it is cancelled, which also stops run()
  };

  // A copy of the header logo. Each copy needs its own mask, or the blue piece
  // loses its cut when another copy goes away.
  const copyLogo = (id) => {
    const copy = logo.cloneNode(true);
    copy.id = id;
    copy.querySelector("mask").id = `${id}-cut`;
    copy.querySelector("[mask]").setAttribute("mask", `url(#${id}-cut)`);
    splash.append(copy);
    return copy;
  };

  const finish = () => {
    if (isDone) return;
    isDone = true;
    document.documentElement.classList.remove("opening"); // shows the header logo
    splash.remove();
    for (const animation of running) animation.cancel();
  };

  const run = async () => {
    const glow = copyLogo("glow");
    const big = copyLogo("big");

    // Scattered and dim, then tidy
    play(big, [{ opacity: 0 }, { opacity: 0.36 }], { duration: 80 });
    await Promise.all(PIECES.map((name, i) => {
      const piece = big.querySelector(`.${name}`);
      piece.style.transformOrigin = ORIGIN[name];
      return play(piece, [{ transform: FROM[name] }, { transform: "none" }],
        { duration: 430, delay: 90 + i * 45, easing: "cubic-bezier(.5,0,.1,1)" });
    }));

    // The lamp comes on, with one dip only
    const lamp = { duration: 260 };
    play(big, [{ opacity: 0.36 }, { opacity: 1, offset: 0.3 }, { opacity: 0.6, offset: 0.5 }, { opacity: 1 }], lamp);
    await play(glow, [{ opacity: 0 }, { opacity: 0.7, offset: 0.3 }, { opacity: 0.2, offset: 0.5 }, { opacity: 0.85 }], lamp);
    await new Promise((resolve) => setTimeout(resolve, 110));
    if (isDone) return;

    // Into the header, to the exact place of its logo
    const here = big.getBoundingClientRect();
    const there = logo.getBoundingClientRect();
    if (there.width === 0) return; // another screen is open
    const move = { duration: 300, easing: "cubic-bezier(.6,0,.2,1)" };
    const target = `translate(${there.left - here.left}px, ${there.top - here.top}px) scale(${there.width / here.width})`;
    await Promise.all([
      play(glow, [{ opacity: 0.85 }, { opacity: 0 }], move),
      play(splash, [{ backgroundColor: getComputedStyle(splash).backgroundColor }, { backgroundColor: "transparent" }], move),
      ...["logo-rest", "greeting"].map((id) => play(document.getElementById(id), [{ opacity: 0, transform: "translateX(-8px)" }, { opacity: 1, transform: "none" }], move)),
      play(big, [{ transform: "none" }, { transform: target }], move),
    ]);
  };

  if (document.documentElement.classList.contains("opening")) {
    // A click, not a touch, so the tap never reaches a button underneath.
    splash.addEventListener("click", finish);
    const waited = splash.getAnimations()[0]?.currentTime ?? 0;
    if (waited > LATEST_START) finish();
    else run().catch(() => {}).then(finish); // also after a tap or an error
  } else {
    splash.remove();
  }
}
