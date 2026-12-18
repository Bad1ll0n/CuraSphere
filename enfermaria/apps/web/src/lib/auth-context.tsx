'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Utilizador } from '@org/shared';
import api, { definirAoExpirarSessao } from './api';
import { useLigacaoServidor } from './estado-ligacao';
import { definirUtilizadorRascunhos, limparRascunhos } from './rascunhos';
import { definirDonoFila, pendentesDe } from './envio-clinico';
import { destinoInicial } from '@/app/(dashboard)/nav-data';
import {
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';

interface LoginResult {
  mfaPendente: boolean;
  mfaChallengeToken?: string;
  mfaSetupObrigatorio?: boolean;
  mfaSetupToken?: string;
  passwordExpirada?: boolean;
  passwordExpiredToken?: string;
}

interface AuthContextType {
  utilizador: Utilizador | null;
  loading: boolean;
  /**
   * Não foi possível confirmar a sessão porque o servidor não responde (rede, 5xx) — não é o
   * mesmo que não ter sessão: não se manda para o login, mostra-se o aviso de servidor em baixo.
   */
  semServidor: boolean;
  login: (numeroFuncionario: string, password: string) => Promise<LoginResult>;
  loginMfa: (mfaChallengeToken: string, code: string) => Promise<void>;
  loginPasskey: (numeroFuncionario?: string) => Promise<void>;
  registerPasskey: (nome?: string) => Promise<void>;
  /** UX-21: `manterRascunhos` no fim por inatividade — o mesmo profissional recupera as notas. */
  logout: (opcoes?: { manterRascunhos?: boolean; motivo?: 'inatividade' }) => void;
  passwordAviso: { ativo: boolean; diasRestantes: number | null };
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [utilizador, setUtilizador] = useState<Utilizador | null>(null);
  const [loading, setLoading] = useState(true);
  const [semServidor, setSemServidor] = useState(false);
  const [passwordAviso, setPasswordAviso] = useState<{ ativo: boolean; diasRestantes: number | null }>({ ativo: false, diasRestantes: null });
  const router = useRouter();
  const queryClient = useQueryClient();

  const confirmarSessao = useCallback(() => {
    api.get('/auth/me')
      .then(({ data }) => { setUtilizador(data); setSemServidor(false); })
      .catch((e) => {
        const status = e?.response?.status;
        // Só 401/403 querem dizer "sem sessão". Rede ou 5xx: o servidor está em baixo — antes
        // ia-se para o /login, que devolvia ao dashboard, e ficava "A carregar..." para sempre.
        const servidor = status === undefined || status >= 500;
        setSemServidor(servidor);
        setUtilizador(null);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { confirmarSessao(); }, [confirmarSessao]);

  // Servidor de volta: confirma-se de novo a sessão, sem o utilizador ter de recarregar.
  const ligacao = useLigacaoServidor();
  useEffect(() => {
    if (!semServidor) return;
    if (!ligacao.emBaixo) { confirmarSessao(); return; }
    const t = setInterval(confirmarSessao, 15_000);
    return () => clearInterval(t);
  }, [semServidor, ligacao.emBaixo, confirmarSessao]);

  useEffect(() => {
    if (!utilizador) return;
    api.get('/auth/password-status')
      .then(({ data }) => { if (data.aviso) setPasswordAviso({ ativo: true, diasRestantes: data.diasRestantes }); })
      .catch(() => { /* vazio */ });
  }, [utilizador?.id]);

  const login = async (numeroFuncionario: string, password: string): Promise<LoginResult> => {
    const { data } = await api.post('/auth/login', { numeroFuncionario, password });
    if (data.mfaPendente) {
      return { mfaPendente: true, mfaChallengeToken: data.mfaChallengeToken };
    }
    if (data.mfaSetupObrigatorio) {
      return { mfaPendente: false, mfaSetupObrigatorio: true, mfaSetupToken: data.mfaSetupToken };
    }
    if (data.passwordExpirada) {
      return { mfaPendente: false, passwordExpirada: true, passwordExpiredToken: data.passwordExpiredToken };
    }
    setUtilizador(data.utilizador);
    if (data.passwordExpiradoAviso) {
      setPasswordAviso({ ativo: true, diasRestantes: data.diasRestantesSenha });
    }
    router.push(destinoInicial(data.utilizador));
    return { mfaPendente: false };
  };

  const loginMfa = async (mfaChallengeToken: string, code: string) => {
    const { data } = await api.post('/auth/mfa/verificar', { mfaChallengeToken, code });
    // A API já não salta a validade da password por o utilizador ter MFA.
    if (data.passwordExpirada && data.passwordExpiredToken) {
      sessionStorage.setItem('passwordExpiredToken', data.passwordExpiredToken);
      router.push('/login/alterar-password');
      return;
    }
    setUtilizador(data.utilizador);
    router.push(destinoInicial(data.utilizador));
  };

  const loginPasskey = async (numeroFuncionario?: string) => {
    const { data: options } = await api.post('/auth/webauthn/auth/options', { numeroFuncionario });
    const response = await startAuthentication({ optionsJSON: options });
    const { data } = await api.post('/auth/webauthn/auth/verify', { numeroFuncionario, response });
    setUtilizador(data.utilizador);
    router.push(destinoInicial(data.utilizador));
  };

  const registerPasskey = async (nome?: string) => {
    const { data: options } = await api.get('/auth/webauthn/register/options');
    const response = await startRegistration({ optionsJSON: options });
    await api.post('/auth/webauthn/register/verify', { response, nome: nome ?? 'Passkey' });
  };

  // UX-21: os rascunhos de notas (memória do separador) são deste utilizador.
  useEffect(() => { definirUtilizadorRascunhos(utilizador?.id ?? null); }, [utilizador?.id]);
  // FE-02: a fila de registos só envia com a sessão de quem registou.
  useEffect(() => { definirDonoFila(utilizador?.id ?? null); }, [utilizador?.id]);
  // FE-02: sessão expirada — navegação no cliente (a fila em memória sobrevive), não um recarregar.
  useEffect(() => {
    definirAoExpirarSessao(() => { setUtilizador(null); router.push('/login'); });
  }, [router]);

  const logout = async (opcoes: { manterRascunhos?: boolean; motivo?: 'inatividade' } = {}) => {
    const porEnviar = pendentesDe(utilizador?.id);
    if (porEnviar > 0 && !opcoes.motivo && !window.confirm(
      `${porEnviar} registo(s) clínico(s) ainda por enviar. Ficam guardados neste separador e são enviados quando voltar a entrar com a sua conta. Sair na mesma?`,
    )) return;
    if (!opcoes.manterRascunhos) limparRascunhos(utilizador?.id ?? null);
    sessionStorage.removeItem('mfaSetupToken');
    sessionStorage.removeItem('pwdExpiredToken');
    queryClient.clear();
    // O ecrã fica já sem dados, mas só se vai para o /login depois de o servidor apagar o cookie:
    // com ele ainda válido, o middleware devolvia ao /dashboard e ficava "A carregar..." para sempre.
    // Com o servidor lento ou em baixo, não se espera mais de 3 s.
    setLoading(true);
    setUtilizador(null);
    setPasswordAviso({ ativo: false, diasRestantes: null });
    await Promise.race([api.post('/auth/logout').catch(() => { /* vazio */ }), new Promise((r) => setTimeout(r, 3000))]);
    setLoading(false);
    router.push(opcoes.motivo ? `/login?motivo=${opcoes.motivo}` : '/login');
  };

  return (
    <AuthContext.Provider value={{ utilizador, loading, semServidor, login, loginMfa, loginPasskey, registerPasskey, logout, passwordAviso }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
