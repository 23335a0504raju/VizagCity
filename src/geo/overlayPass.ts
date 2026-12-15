/**
 * Draws a collection of map markers (labels, pins, dots) after the post-process stages, straight
 * onto the canvas, so the tilt-shift blur leaves them sharp.
 *
 * Cesium's overlay pass runs once after post-processing. It suits markers that already ignore
 * depth (their `disableDepthTestDistance` puts them on the near plane), which is what every
 * marker collection here does. Only render frames are moved: in a pick frame the commands keep
 * their pass, so the markers stay clickable.
 *
 * The billboard shader always declares the globe depth texture (it reads it only for markers that
 * are depth-tested, which these are not), and Cesium no longer has one bound when the overlay pass
 * runs, so the default texture stands in.
 *
 * This reaches into Cesium's frame state (`commandList`, `passes`, `context`), which is not public
 * API; checked against CesiumJS 1.148.
 */

/** Cesium's `Pass.OVERLAY` (Renderer/Pass.js): `Pass` is exported at runtime but not typed. */
const OVERLAY = 14;

interface ContextLike {
  uniformState: { globeDepthTexture: unknown };
  defaultTexture: unknown;
}
interface CommandLike {
  pass: number;
  execute(context: ContextLike, passState?: unknown): void;
}
interface FrameStateLike {
  commandList: CommandLike[];
  passes: { render: boolean };
}

const wrapped = new WeakSet<CommandLike>();

function withGlobeDepth(command: CommandLike) {
  if (wrapped.has(command)) return;
  wrapped.add(command);
  const execute = command.execute.bind(command);
  command.execute = (context, passState) => {
    const state = context.uniformState;
    if (command.pass === OVERLAY && !state.globeDepthTexture) {
      state.globeDepthTexture = context.defaultTexture;
      execute(context, passState);
      state.globeDepthTexture = undefined;
    } else {
      execute(context, passState);
    }
  };
}

export function drawAfterPostProcess<T extends object>(collection: T): T {
  const target = collection as unknown as { update(frameState: FrameStateLike): void };
  const update = target.update.bind(target);
  target.update = (frameState) => {
    const list = frameState.commandList;
    const from = list.length;
    update(frameState);
    if (!frameState.passes.render) return;
    for (let i = from; i < list.length; i++) {
      list[i].pass = OVERLAY;
      withGlobeDepth(list[i]);
    }
  };
  return collection;
}
