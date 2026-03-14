import React, { useEffect, useState } from "react";
import {
  Text,
  View,
  TouchableOpacity,
  Image,
  FlatList,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { supabase } from "../utils/supabase";

export type Story = {
  id: number;
  titile: string | null;
  body: string | null;
  duration: number | null;
  thumbnail: string | null;
  narration_cache?: Record<string, unknown> | null;
};

type Props = {
  navigation: NativeStackNavigationProp<any>;
};

const GAP = 12;
const HORIZONTAL_PADDING = 24;

export default function HomeScreen({ navigation }: Props) {
  const [stories, setStories] = useState<Story[]>([]);
  const [loading, setLoading] = useState(true);
  const { width } = useWindowDimensions();

  const cardWidth = (width - HORIZONTAL_PADDING * 2 - GAP) / 2;

  useEffect(() => {
    fetchStories();
  }, []);

  const fetchStories = async () => {
    const { data, error } = await supabase
      .from("stories")
      .select("id, titile, body, duration, thumbnail, narration_cache")
      .order("created_at", { ascending: false });

    if (!error && data) {
      setStories(data);
    }
    setLoading(false);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
  };

  const renderStory = ({ item, index }: { item: Story; index: number }) => (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => navigation.navigate("Player", { story: item })}
      style={{
        width: cardWidth,
        marginRight: index % 2 === 0 ? GAP : 0,
        marginBottom: GAP,
      }}
      className="bg-dream-surface rounded-2xl overflow-hidden border border-dream-subtle"
    >
      {item.thumbnail ? (
        <Image
          source={{ uri: item.thumbnail }}
          style={{ width: cardWidth, height: cardWidth * 1.2 }}
          resizeMode="cover"
        />
      ) : (
        <View
          style={{ width: cardWidth, height: cardWidth * 1.2 }}
          className="bg-dream-card items-center justify-center"
        >
          <Text className="text-4xl">🌙</Text>
        </View>
      )}
      <View className="p-3">
        <Text className="text-white text-sm font-semibold mb-1" numberOfLines={2}>
          {item.titile}
        </Text>
        <Text className="text-dream-muted text-xs">{item.duration} min</Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView className="flex-1 bg-dream-bg">
      <View className="flex-1 pt-4" style={{ paddingHorizontal: HORIZONTAL_PADDING }}>
        <View className="flex-row justify-between items-center mb-6">
          <View>
            <Text className="text-white text-3xl font-bold">DreamLand</Text>
            <Text className="text-dream-muted text-sm mt-1">
              Your bedtime stories
            </Text>
          </View>
          <TouchableOpacity onPress={handleSignOut}>
            <Text className="text-dream-muted text-sm">Sign Out</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator size="large" color="#3B63FB" />
          </View>
        ) : (
          <FlatList
            data={stories}
            renderItem={renderStory}
            keyExtractor={(item) => item.id.toString()}
            numColumns={2}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 24 }}
            ListEmptyComponent={
              <View className="items-center mt-20">
                <Text className="text-5xl mb-4">🌙</Text>
                <Text className="text-dream-muted text-base">
                  No stories yet
                </Text>
              </View>
            }
          />
        )}
      </View>
      <StatusBar style="light" />
    </SafeAreaView>
  );
}
