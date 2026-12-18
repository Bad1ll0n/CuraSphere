import React, { useState, useEffect, useRef } from 'react';
import * as Sentry from '@sentry/react-native';
import { useTranslation } from 'react-i18next';
import i18n from '../lib/i18n';

import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { View, Text, TouchableOpacity, Modal, ActivityIndicator, StyleSheet, AppState, AppStateStatus, Platform, Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../lib/query-client';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';

import { getUtilizador, limparPersistenciaAntiga, logout, Utilizador } from '../lib/auth';
import api, { setUnauthorizedCallback } from '../lib/api';
import LoginScreen from '../screens/LoginScreen';
import DashboardScreen from '../screens/DashboardScreen';
import DashboardTIScreen from '../screens/DashboardTIScreen';
import IncidentesSubRoleScreen from '../screens/IncidentesSubRoleScreen';
import TarefasScreen from '../screens/TarefasScreen';
import PedidosTIScreen from '../screens/PedidosTIScreen';
import DoentesScreen from '../screens/DoentesScreen';
import MaisScreen from '../screens/MaisScreen';
import QRScannerScreen from '../screens/QRScannerScreen';
import DoenteDetalheScreen from '../screens/DoenteDetalheScreen';
import AuditoriaScreen from '../screens/AuditoriaScreen';
import RegistarVitaisRapidoScreen from '../screens/RegistarVitaisRapidoScreen';

import { useRegistoClinico } from '../components/useRegistoClinico';
import { corpoAdministracao } from '../lib/administracao';
import { SyncStatusBanner } from '../components/SyncStatusBanner';
import { ROLES_ENFERMAGEM, ROLES_CLINICO } from '@org/shared';
import { CORES, estilosTematicos, LETRA, useEsquema } from '../lib/tema';
// Os imports ES são içados: TODOS executam antes de qualquer instrução do corpo do
// módulo. Ter esta chamada no meio da lista de imports não a tornava mais cedo — só
// partia a regra `import/first` (22 erros de lint) e dava uma falsa ideia de
// precedência. Aqui é o mais cedo que o corpo do módulo permite.
Sentry.init({
  dsn: process.env['EXPO_PUBLIC_SENTRY_DSN'] ?? '',
  enabled: process.env['NODE_ENV'] === 'production',
  tracesSampleRate: 0.2,
});

const Tab = createBottomTabNavigator();

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

// ARQ-24: as constantes de papéis vêm da matriz partilhada com a web (libs/shared/permissoes).

function grupoRole(role: string): 'clinical' | 'ti' | 'admin' | 'operacional' | 'direcao' | 'qualidade' {
  if (ROLES_CLINICO.includes(role)) return 'clinical';
  if (role === 'ti') return 'ti';
  if (role === 'administrativo') return 'admin';
  if (role === 'operacional') return 'operacional';
  if (role === 'direcao') return 'direcao';
  if (role === 'qualidade') return 'qualidade';
  return 'clinical';
}

const TAB_ICONS: Record<string, { ativo: IoniconName; inativo: IoniconName }> = {
  Dashboard:    { ativo: 'grid',          inativo: 'grid-outline' },
  Doentes:      { ativo: 'medkit',        inativo: 'medkit-outline' },
  Tarefas:      { ativo: 'checkbox',      inativo: 'checkbox-outline' },
  Vitais:       { ativo: 'pulse',         inativo: 'pulse-outline' },
  Incidentes:   { ativo: 'alert-circle',  inativo: 'alert-circle-outline' },
  Pedidos:      { ativo: 'layers',        inativo: 'layers-outline' },
  Mais:         { ativo: 'menu',          inativo: 'menu-outline' },
  Utilizadores: { ativo: 'people',        inativo: 'people-outline' },
  Auditoria:    { ativo: 'document-text', inativo: 'document-text-outline' },
};

function TabIcon({ label, ativo }: { label: string; ativo: boolean }) {
  const { t } = useTranslation();
  const icons = TAB_ICONS[label];
  const cor = ativo ? '#2563eb' : '#94a3b8';
  return (
    <View style={estilos.tabIcon}>
      <Ionicons name={ativo ? icons.ativo : icons.inativo} size={24} color={cor} />
      <Text style={[estilos.tabLabel, { color: cor }]}>{t(`tabs.${label}`)}</Text>
    </View>
  );
}

function App() {
  // UX-24: o tema da navegação (fundos, cartões, separadores) segue o modo do telemóvel.
  const esquema = useEsquema();
  const temaNavegacao = esquema === 'escuro'
    ? { ...DarkTheme, colors: { ...DarkTheme.colors, background: CORES.escuro.fundo, card: CORES.escuro.superficie, border: CORES.escuro.borda, primary: CORES.escuro.acento } }
    : { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: CORES.claro.fundo, card: CORES.claro.superficie, border: CORES.claro.borda, primary: CORES.claro.acento } };
  const [utilizador, setUtilizador] = useState<Utilizador | null>(null);
  const [loading, setLoading] = useState(true);
  const [scannerAberto, setScannerAberto] = useState(false);
  const [scanDoente, setScanDoente] = useState<string | null>(null);
  const { registar, perguntas } = useRegistoClinico();

  const TIMEOUT_MS = 15 * 60 * 1000;
  const lastActiveRef = useRef<number>(Date.now());
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const avisoMostradoRef = useRef(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', async (nextState: AppStateStatus) => {
      if (appStateRef.current.match(/active/) && nextState === 'background') {
        lastActiveRef.current = Date.now();
      }
      if (appStateRef.current === 'background' && nextState === 'active') {
        if (Date.now() - lastActiveRef.current > TIMEOUT_MS) {
          await logout();
          setUtilizador(null);
        }
      }
      appStateRef.current = nextState;
    });
    return () => sub.remove();
  }, []);

  // Aviso 2 minutos antes do timeout de sessão
  useEffect(() => {
    const intervalo = setInterval(() => {
      if (appStateRef.current !== 'active' || !utilizador) return;
      const inativos = Date.now() - lastActiveRef.current;
      const restantes = TIMEOUT_MS - inativos;
      if (restantes <= 2 * 60 * 1000 && restantes > 0 && !avisoMostradoRef.current) {
        avisoMostradoRef.current = true;
        Alert.alert(
          i18n.t('session.expiringTitle'),
          i18n.t('session.expiringBody'),
          [{ text: 'OK', onPress: () => { lastActiveRef.current = Date.now(); avisoMostradoRef.current = false; } }],
        );
      }
    }, 30_000);
    return () => clearInterval(intervalo);
  }, [utilizador]);

  // Configurar notificações push
  useEffect(() => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
  }, []);

  const registarTokenPush = async () => {
    if (Platform.OS === 'web') return;
    try {
      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== 'granted') return;
      const { data: token } = await Notifications.getExpoPushTokenAsync();
      await api.post('/notificacoes/registar-token', { token, plataforma: Platform.OS });
    } catch { /* silencioso */ }
  };

  useEffect(() => {
    setUnauthorizedCallback(() => setUtilizador(null));

    const iniciar = async () => {
      // SEC-23: o que versões antigas guardavam em disco (token, perfil, password) sai no arranque.
      await limparPersistenciaAntiga();
      const u = await getUtilizador();
      if (!u) { setLoading(false); return; }

      try {
        await api.get('/auth/me');
        setUtilizador(u);
        registarTokenPush();
      } catch {
        await logout();
        setUtilizador(null);
      } finally {
        setLoading(false);
      }
    };

    iniciar();
  }, []);

  if (loading) return (
    <View style={estilos.loading}>
      <ActivityIndicator size="large" color="#2563eb" />
    </View>
  );

  if (!utilizador) return (
    <LoginScreen onLogin={async () => {
      const u = await getUtilizador();
      setUtilizador(u);
    }} />
  );

  return (
    <QueryClientProvider client={queryClient}>
    <SafeAreaProvider>
      {/* Modal scanner QR */}
      <Modal visible={scannerAberto} animationType="slide" onRequestClose={() => setScannerAberto(false)}>
        <QRScannerScreen
          onScan={(id) => { setScannerAberto(false); setScanDoente(id); }}
          onFechar={() => setScannerAberto(false)}
          /*
           * Sem esta prop o botão de administrar do leitor nunca renderizava, e toda a
           * verificação dos 5 certos — checklist, confirmação manual, override com
           * justificação — era código inalcançável. A verificação existia e não estava
           * ligada a nada.
           */
          onAdministrar={async (medicacaoId, qrPayload, justificacao, doenteId, nome, insulina) => {
            // `doenteId` é obrigatório no servidor (1.º certo): sem ele toda a administração pelo
            // leitor dava 400. PROD-16: segue também a hora do ato. FE-03/FE-04: pelo mesmo caminho
            // dos outros ecrãs (chave, fila, dupla verificação, justificação).
            const corpo = { ...corpoAdministracao(doenteId, { qrPayload, observacoes: justificacao || undefined }), ...insulina };
            const r = await registar({ url: `/medicacao/${medicacaoId}/administrar`, corpo, nome });
            if (!r) return;
            setScannerAberto(false);
            if (r === 'enviado') Alert.alert(i18n.t('administer.recordedTitle'), i18n.t('administer.recordedBody'));
          }}
        />
        {/* Dentro deste Modal: no iOS, uma folha aberta por fora ficava por baixo do leitor. */}
        {perguntas}
      </Modal>

      {/* Overlay ficha do doente após scan */}
      {scanDoente && (
        <View style={StyleSheet.absoluteFill}>
          <DoenteDetalheScreen
            doenteId={scanDoente}
            utilizador={utilizador}
            onVoltar={() => setScanDoente(null)}
          />
        </View>
      )}

      {/* UX-24: o estado da sincronização à vista em toda a app. */}
      <SyncStatusBanner global />
      <NavigationContainer theme={temaNavegacao}>
        {grupoRole(utilizador.role) === 'ti' ? (
          /* ── Navigator TI ──────────────────────────────── */
          <Tab.Navigator screenOptions={{ headerShown: false, tabBarShowLabel: false, tabBarStyle: estilos.tabBar, tabBarItemStyle: estilos.tabItem }}>
            <Tab.Screen name="Dashboard" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Dashboard" ativo={focused} /> }}>
              {() => <DashboardTIScreen utilizador={utilizador} />}
            </Tab.Screen>
            <Tab.Screen name="Incidentes" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Incidentes" ativo={focused} /> }}>
              {() => <IncidentesSubRoleScreen utilizador={utilizador} />}
            </Tab.Screen>
            <Tab.Screen name="Pedidos" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Pedidos" ativo={focused} /> }}>
              {() => <PedidosTIScreen utilizador={utilizador} />}
            </Tab.Screen>
            <Tab.Screen name="Mais" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Mais" ativo={focused} /> }}>
              {() => <MaisScreen utilizador={utilizador} onLogout={() => setUtilizador(null)} />}
            </Tab.Screen>
          </Tab.Navigator>
        ) : grupoRole(utilizador.role) === 'direcao' ? (
          /* ── Navigator Direção ─────────────────────────── */
          <Tab.Navigator screenOptions={{ headerShown: false, tabBarShowLabel: false, tabBarStyle: estilos.tabBar, tabBarItemStyle: estilos.tabItem }}>
            <Tab.Screen name="Dashboard" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Dashboard" ativo={focused} /> }}>
              {() => <DashboardTIScreen utilizador={utilizador} />}
            </Tab.Screen>
            <Tab.Screen name="Mais" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Mais" ativo={focused} /> }}>
              {() => <MaisScreen utilizador={utilizador} onLogout={() => setUtilizador(null)} />}
            </Tab.Screen>
          </Tab.Navigator>
        ) : grupoRole(utilizador.role) === 'qualidade' ? (
          /* ── Navigator Qualidade / Compliance ──────────── */
          <Tab.Navigator screenOptions={{ headerShown: false, tabBarShowLabel: false, tabBarStyle: estilos.tabBar, tabBarItemStyle: estilos.tabItem }}>
            <Tab.Screen name="Auditoria" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Auditoria" ativo={focused} /> }}>
              {() => <AuditoriaScreen utilizador={utilizador} />}
            </Tab.Screen>
            <Tab.Screen name="Mais" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Mais" ativo={focused} /> }}>
              {() => <MaisScreen utilizador={utilizador} onLogout={() => setUtilizador(null)} />}
            </Tab.Screen>
          </Tab.Navigator>
        ) : grupoRole(utilizador.role) === 'operacional' ? (
          /* ── Navigator Operacional / Fin-RH ────────────── */
          <Tab.Navigator screenOptions={{ headerShown: false, tabBarShowLabel: false, tabBarStyle: estilos.tabBar, tabBarItemStyle: estilos.tabItem }}>
            <Tab.Screen name="Tarefas" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Tarefas" ativo={focused} /> }}>
              {() => <TarefasScreen />}
            </Tab.Screen>
            <Tab.Screen name="Mais" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Mais" ativo={focused} /> }}>
              {() => <MaisScreen utilizador={utilizador} onLogout={() => setUtilizador(null)} />}
            </Tab.Screen>
          </Tab.Navigator>
        ) : grupoRole(utilizador.role) === 'admin' ? (
          /* ── Navigator Administrativo ───────────────────── */
          <Tab.Navigator screenOptions={{ headerShown: false, tabBarShowLabel: false, tabBarStyle: estilos.tabBar, tabBarItemStyle: estilos.tabItem }}>
            <Tab.Screen name="Doentes" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Doentes" ativo={focused} /> }}>
              {() => <DoentesScreen utilizador={utilizador} />}
            </Tab.Screen>
            <Tab.Screen name="Tarefas" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Tarefas" ativo={focused} /> }}>
              {() => <TarefasScreen />}
            </Tab.Screen>
            <Tab.Screen name="Mais" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Mais" ativo={focused} /> }}>
              {() => <MaisScreen utilizador={utilizador} onLogout={() => setUtilizador(null)} />}
            </Tab.Screen>
          </Tab.Navigator>
        ) : (
          /* ── Navigator Clínico (padrão) ─────────────────── */
          <Tab.Navigator screenOptions={{ headerShown: false, tabBarShowLabel: false, tabBarStyle: estilos.tabBar, tabBarItemStyle: estilos.tabItem }}>
            <Tab.Screen name="Dashboard" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Dashboard" ativo={focused} /> }}>
              {() => <DashboardScreen utilizador={utilizador} />}
            </Tab.Screen>
            <Tab.Screen name="Doentes" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Doentes" ativo={focused} /> }}>
              {() => <DoentesScreen utilizador={utilizador} />}
            </Tab.Screen>
            {ROLES_ENFERMAGEM.includes(utilizador.role) && (
              <Tab.Screen name="Vitais" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Vitais" ativo={focused} /> }}>
                {() => <RegistarVitaisRapidoScreen utilizador={utilizador} />}
              </Tab.Screen>
            )}
            {/* Botão Scan central */}
            <Tab.Screen
              name="Scan"
              component={() => null}
              options={{
                tabBarButton: () => (
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel={i18n.t('a11y.scanQr')} style={estilos.scanBotaoWrapper} onPress={() => setScannerAberto(true)} activeOpacity={0.85}>
                    <View style={estilos.scanCirculo}>
                      <Ionicons name="qr-code-outline" size={24} color="#fff" />
                    </View>
                  </TouchableOpacity>
                ),
              }}
            />
            <Tab.Screen name="Tarefas" component={TarefasScreen} options={{ tabBarIcon: ({ focused }) => <TabIcon label="Tarefas" ativo={focused} /> }} />
            <Tab.Screen name="Mais" options={{ tabBarIcon: ({ focused }) => <TabIcon label="Mais" ativo={focused} /> }}>
              {() => <MaisScreen utilizador={utilizador} onLogout={() => setUtilizador(null)} />}
            </Tab.Screen>
          </Tab.Navigator>
        )}
      </NavigationContainer>
    </SafeAreaProvider>
    </QueryClientProvider>
  );
}

const estilos = estilosTematicos((c) => ({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.fundo },
  tabBar: { height: 72, backgroundColor: c.superficie, borderTopWidth: 1, borderTopColor: c.borda },
  tabItem: { justifyContent: 'center', alignItems: 'center', paddingTop: 10, paddingBottom: 10 },
  tabIcon: { alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabLabel: { fontSize: LETRA.secundario, fontWeight: '500' },
  scanBotaoWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanCirculo: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
    shadowColor: '#2563eb',
    shadowOpacity: 0.45,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 10,
    elevation: 8,
  },
}));

export default Sentry.wrap(App);
