import { Composition } from "remotion";
import { Hiperbolica, DURATION } from "./Scene";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition id="Hiperbolica" component={Hiperbolica} durationInFrames={DURATION} fps={30} width={1080} height={1920} />
  );
};
