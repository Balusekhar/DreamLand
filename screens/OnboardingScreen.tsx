import React, { useRef, useState, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  useWindowDimensions,
  TouchableOpacity,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";

type Props = {
  navigation: NativeStackNavigationProp<any>;
};

const slides = [
  {
    emoji: "🌙",
    title: "Drift into a\nworld of stories",
    subtitle:
      "Unwind with handcrafted bedtime tales that gently guide you to sleep, every single night.",
  },
  {
    emoji: "🌍",
    title: "Listen in\nyour language",
    subtitle:
      "Enjoy stories narrated in your native tongue. Because comfort sounds like home.",
  },
  {
    emoji: "✨",
    title: "Sleep\npeacefully tonight",
    subtitle:
      "Fall asleep faster and wake up refreshed. Your nightly ritual starts here.",
  },
];

export default function OnboardingScreen({ navigation }: Props) {
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const index = Math.round(e.nativeEvent.contentOffset.x / width);
      setActiveIndex(index);
    },
    [width]
  );

  const handleGetStarted = async () => {
    await AsyncStorage.setItem("onboardingComplete", "true");
    navigation.replace("SignUp");
  };

  const handleNext = () => {
    if (activeIndex < slides.length - 1) {
      scrollRef.current?.scrollTo({
        x: (activeIndex + 1) * width,
        animated: true,
      });
    }
  };

  return (
    <View className="flex-1 bg-dream-bg">
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        bounces={false}
      >
        {slides.map((slide, index) => (
          <View
            key={index}
            style={{ width }}
            className="flex-1 justify-center px-8"
          >
            <Text className="text-8xl mb-6">{slide.emoji}</Text>
            <Text className="text-white text-5xl font-bold leading-tight mb-4">
              {slide.title}
            </Text>
            <Text className="text-dream-muted text-lg leading-relaxed">
              {slide.subtitle}
            </Text>
          </View>
        ))}
      </ScrollView>

      <View className="px-8 pb-12">
        {/* Dot indicators */}
        <View className="flex-row justify-center mb-8 gap-2">
          {slides.map((_, index) => (
            <View
              key={index}
              className={`h-2 rounded-full ${
                index === activeIndex
                  ? "w-6 bg-white"
                  : "w-2 bg-dream-subtle"
              }`}
            />
          ))}
        </View>

        {activeIndex === slides.length - 1 ? (
          <TouchableOpacity
            onPress={handleGetStarted}
            activeOpacity={0.8}
            className="bg-dream-accent rounded-2xl py-4 items-center"
          >
            <Text className="text-white text-lg font-bold">Get Started</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={handleNext}
            activeOpacity={0.8}
            className="bg-dream-accent rounded-2xl py-4 items-center"
          >
            <Text className="text-white text-lg font-bold">Next</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}
