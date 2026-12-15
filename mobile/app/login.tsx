/**
 * Expo Router Login & Instant Demo Mode Screen (`mobile/app/login.tsx`).
 *
 * Showcases Uinta Pine & Sandstone branding, zero-setup Coach & Parent Demo Mode,
 * Sign in with Apple (Guideline 4.8), Sign in with Google, Invite Code redemption,
 * and unauthenticated Privacy Policy & Terms links.
 */

import { useState } from 'react';
import {
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Redirect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import squadlogicIcon from '../assets/icon.png';
import {
  Badge,
  Card,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
} from '../src/components/ui.js';
import { MOBILE_LEGAL_LINKS } from '../src/screens/auth-screen.js';
import { useMobileApp } from '../src/state/mobile-app-context.js';

export { loginRoute } from '../src/navigation/route-manifests.js';

export default function LoginScreen() {
  const { session, theme, enterDemoMode, signInLivePreview } = useMobileApp();
  const [inviteCode, setInviteCode] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);

  if (session.mode !== 'signed_out') {
    return <Redirect href="/(tabs)/chat" />;
  }

  const handleJoinInvite = () => {
    const trimmed = inviteCode.trim();
    if (trimmed.length < 4) {
      setInviteError('Enter a team invite code (e.g., WASATCH-2026).');
      return;
    }
    setInviteError(null);
    signInLivePreview('Invite', trimmed);
  };

  const openLegalUrl = (url: string) => {
    void Linking.openURL(url).catch(() => {
      // Ignore link failures on restricted simulators
    });
  };

  return (
    <ScreenContainer scrollable edges={['top', 'bottom', 'left', 'right']}>
      {/* Brand Hero */}
      <View style={styles.heroContainer}>
        <View
          style={[
            styles.iconFrame,
            {
              backgroundColor: theme.colors.pineSoft,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <Image
            source={squadlogicIcon}
            style={styles.appIcon}
            resizeMode="cover"
            accessibilityLabel="SquadLogic app icon"
          />
        </View>
        <Badge
          label="Uinta Pine & Sandstone · NICA Field Ops"
          tone="pine"
          iconName="trail-sign-outline"
        />
        <Text style={[styles.brandTitle, { color: theme.colors.ink }]}>
          SquadLogic
        </Text>
        <Text style={[styles.brandTagline, { color: theme.colors.inkMuted }]}>
          Utah Mountain Bike & Endurance Team Ops
        </Text>
      </View>

      {/* Instant Zero-Setup Demo Mode Card */}
      <Card
        style={[
          styles.demoCard,
          {
            borderColor: theme.colors.pine,
            borderWidth: 1.5,
          },
        ]}
      >
        <View style={styles.cardHeaderRow}>
          <Badge label="INSTANT DEMO MODE" tone="sandstone" iconName="flash" />
          <Text style={[styles.zeroSetupTag, { color: theme.colors.inkMuted }]}>
            Zero setup
          </Text>
        </View>
        <Text style={[styles.cardTitle, { color: theme.colors.ink }]}>
          Explore Wasatch Trail MTB Squad
        </Text>
        <Text style={[styles.cardBody, { color: theme.colors.inkMuted }]}>
          Test SafeSport supervised chat, offline Trailhead check-ins, Face ID
          medical cards, and gloved Lap Tapper splits with 100% synthetic demo
          riders.
        </Text>

        <View style={styles.buttonStack}>
          <PrimaryButton
            label="Demo as Coach / Ride Leader"
            iconName="bicycle"
            onPress={() => enterDemoMode('coach')}
          />
          <Text style={[styles.roleHint, { color: theme.colors.inkMuted }]}>
            All 5 tabs: Chat, Schedule, Trailhead, Lap Tapper & Account
          </Text>

          <SecondaryButton
            label="Demo as Parent"
            iconName="people-outline"
            onPress={() => enterDemoMode('parent')}
          />
          <Text style={[styles.roleHint, { color: theme.colors.inkMuted }]}>
            3 tabs: Chat, Schedule & Account (field-ops tabs role-gated)
          </Text>
        </View>
      </Card>

      {/* Live Account Sign-In Card */}
      <Card style={styles.liveCard}>
        <Text style={[styles.cardTitle, { color: theme.colors.ink }]}>
          Live Account Sign-In
        </Text>
        <Text style={[styles.cardBody, { color: theme.colors.inkMuted }]}>
          Sign in with your SquadLogic team account or redeem a coach invite code.
        </Text>

        <View style={styles.buttonStack}>
          <Pressable
            accessibilityRole="button"
            onPress={() => signInLivePreview('Apple')}
            style={({ pressed }) => [
              styles.appleButton,
              {
                backgroundColor: theme.isDark ? '#FFFFFF' : '#181A1B',
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Ionicons
              name="logo-apple"
              size={20}
              color={theme.isDark ? '#181A1B' : '#FFFFFF'}
              style={styles.oauthIcon}
            />
            <Text
              style={[
                styles.appleButtonText,
                { color: theme.isDark ? '#181A1B' : '#FFFFFF' },
              ]}
            >
              Continue with Apple
            </Text>
          </Pressable>

          <SecondaryButton
            label="Continue with Google"
            iconName="logo-google"
            onPress={() => signInLivePreview('Google')}
          />
        </View>

        <View
          style={[styles.dividerRow, { borderTopColor: theme.colors.border }]}
        >
          <Text style={[styles.inviteLabel, { color: theme.colors.ink }]}>
            Have a Team Invite Code?
          </Text>
          <View style={styles.inviteInputRow}>
            <TextInput
              value={inviteCode}
              onChangeText={(text) => {
                setInviteCode(text);
                if (inviteError) setInviteError(null);
              }}
              placeholder="e.g. WASATCH-2026"
              placeholderTextColor={theme.colors.inkMuted}
              autoCapitalize="characters"
              autoCorrect={false}
              style={[
                styles.inviteInput,
                {
                  color: theme.colors.ink,
                  backgroundColor: theme.colors.bg,
                  borderColor: inviteError
                    ? theme.colors.danger
                    : theme.colors.borderStrong,
                },
              ]}
            />
            <PrimaryButton
              label="Join"
              onPress={handleJoinInvite}
              style={styles.joinBtn}
            />
          </View>
          {inviteError ? (
            <Text style={[styles.errorText, { color: theme.colors.danger }]}>
              {inviteError}
            </Text>
          ) : null}
        </View>
      </Card>

      {/* Legal Footer (Apple Guideline 5.1.1) */}
      <View style={styles.legalFooter}>
        <Pressable
          accessibilityRole="link"
          onPress={() => openLegalUrl(MOBILE_LEGAL_LINKS.privacyPolicyUrl)}
          style={styles.legalLinkTouch}
        >
          <Text style={[styles.legalLinkText, { color: theme.colors.pine }]}>
            Privacy Policy
          </Text>
        </Pressable>
        <Text style={[styles.legalDot, { color: theme.colors.inkMuted }]}>
          ·
        </Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => openLegalUrl(MOBILE_LEGAL_LINKS.termsOfServiceUrl)}
          style={styles.legalLinkTouch}
        >
          <Text style={[styles.legalLinkText, { color: theme.colors.pine }]}>
            Terms of Service
          </Text>
        </Pressable>
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  heroContainer: {
    alignItems: 'center',
    paddingTop: 12,
    paddingBottom: 4,
    gap: 8,
  },
  iconFrame: {
    width: 82,
    height: 82,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  appIcon: {
    width: 82,
    height: 82,
  },
  brandTitle: {
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  brandTagline: {
    fontSize: 15,
    fontWeight: '500',
    textAlign: 'center',
  },
  demoCard: {
    gap: 10,
  },
  liveCard: {
    gap: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  zeroSetupTag: {
    fontSize: 12,
    fontWeight: '600',
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  cardBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  buttonStack: {
    gap: 8,
    marginTop: 4,
  },
  roleHint: {
    fontSize: 12,
    marginBottom: 4,
    paddingHorizontal: 2,
  },
  appleButton: {
    minHeight: 48,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  oauthIcon: {
    marginRight: 8,
  },
  appleButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  dividerRow: {
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 4,
    gap: 8,
  },
  inviteLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  inviteInputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  inviteInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    fontWeight: '600',
  },
  joinBtn: {
    minWidth: 76,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
  },
  legalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  legalLinkTouch: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  legalLinkText: {
    fontSize: 13,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  legalDot: {
    fontSize: 14,
  },
});
