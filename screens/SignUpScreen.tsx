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

export default function SignUpScreen({ navigation }: Props) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [selectedLang, setSelectedLang] = useState("en");
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [loading, setLoading] = useState(false);

  const selectedLabel =
    LANGUAGES.find((l) => l.code === selectedLang)?.label ?? "English";

  const handleSignUp = async () => {
    if (!fullName.trim() || !email.trim() || !password.trim()) {
      Alert.alert("Missing fields", "Please fill in all fields.");
      return;
    }

    if (password.length < 6) {
      Alert.alert("Weak password", "Password must be at least 6 characters.");
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
      });

      if (error) {
        Alert.alert("Sign up failed", error.message);
        return;
      }

      if (data.user) {
        const { error: profileError } = await supabase
          .from("profiles")
          .insert({
            id: data.user.id,
            full_name: fullName.trim(),
            email: email.trim(),
            preferred_language: selectedLang,
          });

        if (profileError) {
          console.warn("Profile insert error:", profileError.message);
        }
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
            Create your{"\n"}account
          </Text>
          <Text className="text-dream-muted text-base mb-10">
            Start your journey to better sleep tonight.
          </Text>

          <View className="gap-4">
            <View>
              <Text className="text-dream-muted text-sm mb-2 ml-1">
                Full Name
              </Text>
              <TextInput
                className="bg-dream-surface text-white text-base px-5 py-4 rounded-2xl border border-dream-subtle"
                placeholder="Your name"
                placeholderTextColor="#5A6B8A"
                value={fullName}
                onChangeText={setFullName}
                autoCapitalize="words"
              />
            </View>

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
                placeholder="At least 6 characters"
                placeholderTextColor="#5A6B8A"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
              />
            </View>

            <View>
              <Text className="text-dream-muted text-sm mb-2 ml-1">
                Preferred Language
              </Text>
              <TouchableOpacity
                onPress={() => setShowLangPicker(!showLangPicker)}
                activeOpacity={0.8}
                className="bg-dream-surface px-5 py-4 rounded-2xl border border-dream-subtle flex-row justify-between items-center"
              >
                <Text className="text-white text-base">{selectedLabel}</Text>
                <Text className="text-dream-muted text-sm">
                  {showLangPicker ? "▲" : "▼"}
                </Text>
              </TouchableOpacity>

              {showLangPicker && (
                <View className="bg-dream-surface mt-2 rounded-2xl border border-dream-subtle overflow-hidden">
                  {LANGUAGES.map((lang) => (
                    <TouchableOpacity
                      key={lang.code}
                      onPress={() => {
                        setSelectedLang(lang.code);
                        setShowLangPicker(false);
                      }}
                      className={`px-5 py-3 border-b border-dream-subtle ${
                        selectedLang === lang.code ? "bg-dream-card" : ""
                      }`}
                    >
                      <Text
                        className={`text-base ${
                          selectedLang === lang.code
                            ? "text-dream-accent font-semibold"
                            : "text-white"
                        }`}
                      >
                        {lang.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          </View>

          <TouchableOpacity
            onPress={handleSignUp}
            activeOpacity={0.8}
            disabled={loading}
            className="bg-dream-accent rounded-2xl py-4 items-center mt-8"
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text className="text-white text-lg font-bold">Sign Up</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => navigation.navigate("Login")}
            className="mt-6 items-center"
          >
            <Text className="text-dream-muted text-base">
              Already have an account?{" "}
              <Text className="text-dream-accent font-semibold">Log In</Text>
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
