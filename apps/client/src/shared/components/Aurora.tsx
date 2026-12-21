import { useId } from "react";
import { View } from "react-native";
import Svg, { Defs, LinearGradient as Fade, Path, Stop } from "react-native-svg";

// Decorative light only. The forecast is presented as text, never encoded in the wave.
export function Aurora({ height = 76 }: { height?: number }) {
  const id = "polar" + useId().replace(/[^a-z0-9]/gi, "");
  return (
    <View pointerEvents="none" aria-hidden style={{ height }}>
      <Svg width="100%" height="100%" viewBox="0 0 360 76" preserveAspectRatio="none">
        <Defs>
          <Fade id={id} x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0" stopColor="#087CCA" stopOpacity={0} />
            <Stop offset=".7" stopColor="#00DDFB" stopOpacity={.38} />
            <Stop offset=".94" stopColor="#62FFF2" stopOpacity={.9} />
            <Stop offset="1" stopColor="#058DFF" stopOpacity={0} />
          </Fade>
        </Defs>
        {Array.from({ length: 90 }, (_, i) => {
          const y = 56 + 7 * Math.cos(i / 7) - 32 * Math.exp(-(((i - 81) / 15) ** 2));
          const h = 19 + 9 * Math.sin(i / 6) + 7 * Math.sin(i * 9);
          return <Path key={i} d={`M${4*i-7} ${y-h} l11 -7 -2 ${h+9} -7 1 Z`}
            opacity={.35 + .13 * Math.sin(i * 5)} fill={`url(#${id})`} />;
        })}
        {[24, 14, 7, 3, 1].map((width, index) => (
          <Path key={width} d="M0 63 C42 63 57 43 105 51 S157 69 200 61 S261 35 301 29 S335 30 360 35"
            stroke={index < 2 ? "#00AFFF" : "#54FFEE"} strokeWidth={width}
            opacity={0.09 + index * 0.045} fill="none" />
        ))}
      </Svg>
    </View>
  );
}
