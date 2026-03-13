import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { supabase } from "../utils/supabase";

type Props = {
  navigation: NativeStackNavigationProp<any>;
};

export default function LoginScreen({ navigation }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) {
      Alert.alert("Missing fields", "Please enter your email and password.");
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        Alert.alert("Login failed", error.message);
      }
    } catch (err) {
      Alert.alert("Error", "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-dream-bg"
    >
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-1 justify-center px-8 py-12">
          <Text className="text-5xl mb-2">🌙</Text>
          <Text className="text-white text-4xl font-bold mb-2">
            Welcome{"\n"}back
          </Text>
          <Text className="text-dream-muted text-base mb-10">
            Sign in to continue your bedtime journey.
          </Text>

          <View className="gap-4">
            <View>
              <Text className="text-dream-muted text-sm mb-2 ml-1">Email</Text>
              <TextInput
                className="bg-dream-surface text-white text-base px-5 py-4 rounded-2xl border border-dream-subtle"
                placeholder="you@example.com"
                placeholderTextColor="#5A6B8A"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <View>
              <Text className="text-dream-muted text-sm mb-2 ml-1">
                Password
              </Text>
              <TextInput
                className="bg-dream-surface text-white text-base px-5 py-4 rounded-2xl border border-dream-subtle"
                placeholder="Enter your password"
                placeholderTextColor="#5A6B8A"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
              />
            </View>
          </View>

          <TouchableOpacity
            onPress={handleLogin}
            activeOpacity={0.8}
            disabled={loading}
            className="bg-dream-accent rounded-2xl py-4 items-center mt-8"
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text className="text-white text-lg font-bold">Log In</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => navigation.navigate("SignUp")}
            className="mt-6 items-center"
          >
            <Text className="text-dream-muted text-base">
              Don't have an account?{" "}
              <Text className="text-dream-accent font-semibold">Sign Up</Text>
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
