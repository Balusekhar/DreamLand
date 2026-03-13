import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ScrollView,
  useWindowDimensions,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { RouteProp } from "@react-navigation/native";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import {
  useAudioPlayer,
  useAudioPlayerStatus,
  AudioModule,
} from "expo-audio";
import type { Story } from "./HomeScreen";
import { synthesizeStoryStreaming } from "../utils/tts";

const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "hi", label: "हिन्दी" },
  { code: "ja", label: "日本語" },
  { code: "zh", label: "中文" },
  { code: "ar", label: "العربية" },
  { code: "pt", label: "Português" },
  { code: "ko", label: "한국어" },
];

const SKIP_SEC = 15;

type Props = {
  navigation: NativeStackNavigationProp<any>;
  route: RouteProp<{ Player: { story: Story } }, "Player">;
};

export default function PlayerScreen({ navigation, route }: Props) {
  const { story } = route.params;
  const { width } = useWindowDimensions();
  const artworkSize = width - 80;

  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);

  const [selectedLang, setSelectedLang] = useState("en");
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRepeat, setIsRepeat] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [overallPosSec, setOverallPosSec] = useState(0);
  const [totalDurSec, setTotalDurSec] = useState(0);

  const audioFilesRef = useRef<string[]>([]);
  const chunkDurationsRef = useRef<number[]>([]);
  const currentChunkRef = useRef(0);
  const totalChunksRef = useRef(0);
  const waitingForChunkRef = useRef<number | null>(null);
  const isRepeatRef = useRef(false);
  const mountedRef = useRef(true);
  const synthesisIdRef = useRef(0);
  const shouldAutoPlayRef = useRef(false);
  const seekAfterLoadRef = useRef<number | null>(null);

  useEffect(() => {
    isRepeatRef.current = isRepeat;
  }, [isRepeat]);

  // Configure audio mode for bedtime listening
  useEffect(() => {
    AudioModule.setAudioModeAsync({ playsInSilentMode: true });
  }, []);

  // Track position from player status
  useEffect(() => {
    if (!status.isLoaded) return;
    let completed = 0;
    for (let i = 0; i < currentChunkRef.current; i++) {
      completed += chunkDurationsRef.current[i] ?? 0;
    }
    setOverallPosSec(completed + status.currentTime);
  }, [status.currentTime, status.isLoaded]);

  // When a new chunk loads, record its duration and handle pending actions
  useEffect(() => {
    if (!status.isLoaded || status.duration <= 0) return;

    const idx = currentChunkRef.current;
    if (!chunkDurationsRef.current[idx]) {
      chunkDurationsRef.current[idx] = status.duration;
      const known = chunkDurationsRef.current.reduce(
        (a, b) => a + (b || 0),
        0
      );
      const totalChunks = totalChunksRef.current || audioFilesRef.current.length;
      const knownCount = chunkDurationsRef.current.filter(
        (d) => d > 0
      ).length;
      const avg = knownCount > 0 ? known / knownCount : 0;
      setTotalDurSec(known + avg * (totalChunks - knownCount));
    }

    if (seekAfterLoadRef.current !== null) {
      player.seekTo(seekAfterLoadRef.current);
      seekAfterLoadRef.current = null;
    }

    if (shouldAutoPlayRef.current) {
      shouldAutoPlayRef.current = false;
      player.play();
    }
  }, [status.isLoaded, status.duration, player]);

  // Handle end of chunk via playbackStatusUpdate
  const didFinishRef = useRef(false);
  useEffect(() => {
    const sub = player.addListener("playbackStatusUpdate", (s: any) => {
      if (!mountedRef.current) return;
      const reachedEnd =
        s.isLoaded && !s.playing && s.currentTime > 0 && s.duration > 0 && s.currentTime >= s.duration - 0.15;

      if (reachedEnd && !didFinishRef.current) {
        didFinishRef.current = true;
        const nextIdx = currentChunkRef.current + 1;

        if (nextIdx < audioFilesRef.current.length) {
          currentChunkRef.current = nextIdx;
          shouldAutoPlayRef.current = true;
          player.replace({ uri: audioFilesRef.current[nextIdx] });
        } else if (nextIdx < totalChunksRef.current) {
          waitingForChunkRef.current = nextIdx;
          setIsBuffering(true);
        } else if (isRepeatRef.current) {
          currentChunkRef.current = 0;
          shouldAutoPlayRef.current = true;
          player.replace({ uri: audioFilesRef.current[0] });
        } else {
          setOverallPosSec(0);
          currentChunkRef.current = 0;
          player.replace({ uri: audioFilesRef.current[0] });
        }
      } else if (!reachedEnd) {
        didFinishRef.current = false;
      }
    });
    return () => sub.remove();
  }, [player]);

  async function synthesize(langCode: string) {
    const thisId = ++synthesisIdRef.current;
    setIsLoading(true);
    setIsBuffering(false);
    setError(null);
    setOverallPosSec(0);
    setTotalDurSec(0);
    waitingForChunkRef.current = null;
    try {
      player.pause();
    } catch {}

    audioFilesRef.current = [];
    chunkDurationsRef.current = [];
    totalChunksRef.current = 0;

    if (!story.body) {
      setError("This story has no content to narrate.");
      setIsLoading(false);
      return;
    }

    try {
      await synthesizeStoryStreaming(
        story.body,
        langCode,
        story.id,
        (chunkIndex, uri, totalChunks) => {
          if (synthesisIdRef.current !== thisId || !mountedRef.current) return;

          totalChunksRef.current = totalChunks;
          audioFilesRef.current.push(uri);

          if (chunkIndex === 0) {
            chunkDurationsRef.current = new Array(totalChunks).fill(0);
            currentChunkRef.current = 0;
            shouldAutoPlayRef.current = true;
            player.replace({ uri });
            setIsLoading(false);
          }

          if (waitingForChunkRef.current === chunkIndex) {
            waitingForChunkRef.current = null;
            setIsBuffering(false);
            currentChunkRef.current = chunkIndex;
            shouldAutoPlayRef.current = true;
            didFinishRef.current = false;
            player.replace({ uri });
          }
        },
        () => synthesisIdRef.current === thisId && mountedRef.current,
      );
    } catch (e: any) {
      if (synthesisIdRef.current === thisId && mountedRef.current) {
        totalChunksRef.current = audioFilesRef.current.length;
        if (waitingForChunkRef.current !== null) {
          waitingForChunkRef.current = null;
          setIsBuffering(false);
        }
        if (audioFilesRef.current.length === 0) {
          setError(e.message ?? "Failed to prepare story audio.");
          setIsLoading(false);
        }
      }
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    synthesize("en");
    return () => {
      mountedRef.current = false;
      try {
        player.pause();
      } catch {}
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function togglePlay() {
    if (isLoading || isBuffering) return;
    if (status.playing) {
      player.pause();
    } else {
      player.play();
    }
  }

  function seekToOverall(targetSec: number) {
    let accumulated = 0;
    for (let i = 0; i < chunkDurationsRef.current.length; i++) {
      const dur =
        chunkDurationsRef.current[i] || (status.isLoaded ? status.duration : 0);
      if (accumulated + dur > targetSec) {
        const offset = targetSec - accumulated;
        if (i === currentChunkRef.current) {
          player.seekTo(offset);
        } else {
          currentChunkRef.current = i;
          shouldAutoPlayRef.current = status.playing;
          seekAfterLoadRef.current = offset;
          player.replace({ uri: audioFilesRef.current[i] });
        }
        return;
      }
      accumulated += dur;
    }
  }

  function handleSkipForward() {
    if (isLoading || !status.isLoaded) return;
    seekToOverall(Math.min(overallPosSec + SKIP_SEC, totalDurSec - 0.5));
  }

  function handleSkipBack() {
    if (isLoading || !status.isLoaded) return;
    seekToOverall(Math.max(0, overallPosSec - SKIP_SEC));
  }

  function handleLangChange(code: string) {
    setSelectedLang(code);
    setShowLangPicker(false);
    synthesize(code);
  }

  const progress = totalDurSec > 0 ? overallPosSec / totalDurSec : 0;

  const formatTime = (sec: number) => {
    const total = Math.max(0, Math.floor(sec));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  const selectedLabel =
    LANGUAGES.find((l) => l.code === selectedLang)?.label ?? "English";

  return (
    <SafeAreaView className="flex-1 bg-dream-bg">
      <View className="flex-1">
        {/* Top bar */}
        <View className="flex-row justify-between items-center px-6 pt-2 pb-4">
          <TouchableOpacity
            onPress={() => {
              try {
                player.pause();
              } catch {}
              navigation.goBack();
            }}
            className="w-10 h-10 items-center justify-center rounded-full bg-dream-surface"
          >
            <Ionicons name="chevron-down" size={22} color="#fff" />
          </TouchableOpacity>
          <Text className="text-white text-base font-semibold">
            Now Playing
          </Text>
          <TouchableOpacity className="w-10 h-10 items-center justify-center rounded-full bg-dream-surface">
            <Ionicons name="ellipsis-horizontal" size={20} color="#8E9BB3" />
          </TouchableOpacity>
        </View>

        {/* Artwork */}
        <View className="items-center mb-8 px-10">
          {story.thumbnail ? (
            <Image
              source={{ uri: story.thumbnail }}
              style={{
                width: artworkSize,
                height: artworkSize,
                borderRadius: 24,
              }}
              resizeMode="cover"
            />
          ) : (
            <View
              style={{
                width: artworkSize,
                height: artworkSize,
                borderRadius: 24,
              }}
              className="bg-dream-surface items-center justify-center"
            >
              <Ionicons name="moon" size={80} color="#3B63FB" />
            </View>
          )}
        </View>

        {/* Title & subtitle */}
        <View className="px-10 mb-4">
          <Text
            className="text-white text-2xl font-bold text-center mb-1"
            numberOfLines={2}
          >
            {story.titile}
          </Text>
          <Text className="text-dream-muted text-sm text-center">
            Bedtime Story · {story.duration} min
          </Text>
        </View>

        {/* Language selector */}
        <View className="px-10">
          <TouchableOpacity
            onPress={() => setShowLangPicker(!showLangPicker)}
            activeOpacity={0.8}
            disabled={isLoading}
            className="bg-dream-surface self-center px-5 py-2.5 rounded-full flex-row items-center mb-5 border border-dream-subtle"
            style={{ opacity: isLoading ? 0.5 : 1 }}
          >
            <MaterialIcons name="translate" size={16} color="#fff" />
            <Text className="text-white text-sm font-medium ml-2">
              {selectedLabel}
            </Text>
            <Ionicons
              name={showLangPicker ? "chevron-up" : "chevron-down"}
              size={14}
              color="#8E9BB3"
              style={{ marginLeft: 6 }}
            />
          </TouchableOpacity>

          {showLangPicker && (
            <ScrollView
              className="bg-dream-surface rounded-2xl border border-dream-subtle mb-4"
              style={{ maxHeight: 200 }}
              showsVerticalScrollIndicator={false}
            >
              {LANGUAGES.map((lang) => (
                <TouchableOpacity
                  key={lang.code}
                  onPress={() => handleLangChange(lang.code)}
                  className={`px-5 py-3.5 flex-row items-center justify-between border-b border-dream-subtle ${
                    selectedLang === lang.code ? "bg-dream-card" : ""
                  }`}
                >
                  <Text
                    className={`text-sm ${
                      selectedLang === lang.code
                        ? "text-dream-accent font-semibold"
                        : "text-white"
                    }`}
                  >
                    {lang.label}
                  </Text>
                  {selectedLang === lang.code && (
                    <Ionicons name="checkmark" size={18} color="#3B63FB" />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>

        {/* Loading / Error */}
        {isLoading && !error && (
          <View className="items-center justify-center py-6">
            <ActivityIndicator size="large" color="#3B63FB" />
            <Text className="text-dream-muted text-sm mt-3">
              Preparing narration...
            </Text>
          </View>
        )}

        {error && (
          <View className="px-10 items-center py-6">
            <Text className="text-red-400 text-sm text-center">{error}</Text>
            <TouchableOpacity
              onPress={() => synthesize(selectedLang)}
              className="mt-3 bg-dream-accent px-6 py-2.5 rounded-full"
            >
              <Text className="text-white text-sm font-semibold">Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {isBuffering && (
          <View className="items-center justify-center py-3">
            <ActivityIndicator size="small" color="#3B63FB" />
            <Text className="text-dream-muted text-xs mt-2">
              Buffering...
            </Text>
          </View>
        )}

        {/* Bottom controls */}
        <View className="mt-auto px-10 pb-6">
          {/* Progress bar */}
          <View className="mb-4">
            <View className="h-1.5 bg-dream-subtle rounded-full overflow-hidden">
              <View
                className="h-1.5 bg-dream-accent rounded-full"
                style={{
                  width: `${Math.min(Math.max(progress * 100, 0), 100)}%`,
                }}
              />
            </View>
            <View className="flex-row justify-between mt-2">
              <Text className="text-dream-muted text-xs">
                {formatTime(overallPosSec)}
              </Text>
              <Text className="text-dream-muted text-xs">
                {formatTime(totalDurSec)}
              </Text>
            </View>
          </View>

          {/* Playback controls */}
          <View className="flex-row items-center justify-between">
            <TouchableOpacity activeOpacity={0.7} className="p-2">
              <Ionicons name="shuffle" size={22} color="#8E9BB3" />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleSkipBack}
              activeOpacity={0.7}
              className="p-2"
              disabled={isLoading}
            >
              <Ionicons
                name="play-skip-back"
                size={28}
                color={isLoading ? "#4A5568" : "#fff"}
              />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={togglePlay}
              activeOpacity={0.8}
              disabled={isLoading && !error}
              className="bg-dream-accent w-16 h-16 rounded-full items-center justify-center"
              style={{
                shadowColor: "#3B63FB",
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: isLoading ? 0 : 0.4,
                shadowRadius: 12,
                elevation: isLoading ? 0 : 8,
                opacity: isLoading ? 0.5 : 1,
              }}
            >
              {isLoading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons
                  name={status.playing ? "pause" : "play"}
                  size={28}
                  color="#fff"
                  style={status.playing ? {} : { marginLeft: 3 }}
                />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleSkipForward}
              activeOpacity={0.7}
              className="p-2"
              disabled={isLoading}
            >
              <Ionicons
                name="play-skip-forward"
                size={28}
                color={isLoading ? "#4A5568" : "#fff"}
              />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setIsRepeat(!isRepeat)}
              activeOpacity={0.7}
              className="p-2"
            >
              <Ionicons
                name="repeat"
                size={22}
                color={isRepeat ? "#3B63FB" : "#8E9BB3"}
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>
      <StatusBar style="light" />
    </SafeAreaView>
  );
}
