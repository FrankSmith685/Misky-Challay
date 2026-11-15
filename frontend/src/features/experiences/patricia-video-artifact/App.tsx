/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { VerticalVideoPlayer } from './components/VerticalVideoPlayer';

export type PatriciaVideoArtifactProps = {
  videoSrc?: string;
  recipient?: string;
  eyebrow?: string;
  greeting?: string;
  shareTitle?: string;
  shareMessage?: string;
};

export default function App(props: PatriciaVideoArtifactProps) {
  return (
    <main className="patricia-video-artifact w-full bg-surface-muted flex flex-col items-center justify-center sm:p-4">
      <VerticalVideoPlayer {...props} />
    </main>
  );
}
