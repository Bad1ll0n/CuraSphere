# Briefing da revisão completa do CuraSphere (equipa sénior)

Objetivo do dono do produto: uma aplicação **10/10**. Correção, segurança, facilidade de uso, design, performance e funcionalidades úteis. Cada membro da equipa revê a aplicação **pela sua área** e escreve um relatório. O project manager junta tudo no fim.

## O produto
CuraSphere: aplicação hospitalar (enfermaria, clínica, farmácia, gestão, portal do doente, acesso da família). Português europeu (PT-PT), com inglês parcial.
- Monorepo Nx em `C:\Users\Badillon\Projetos\CuraSphere\enfermaria`:
  - `apps/api`: NestJS + Prisma 7 + Postgres (`prisma/schema.prisma`, `src/app/*`);
  - `apps/web`: Next.js 16 (`src/app/(dashboard)/…`, `src/components`, `src/messages/pt.json|en.json`);
  - `apps/mobile`: Expo;
  - `apps/web-e2e`: Playwright;
  - `libs/shared`.
- A documentação está em `enfermaria/docs/*.md` (âmbito, interoperabilidade, RGPD, alta disponibilidade, etc.) e em `enfermaria/*.md`.
- Já houve uma revisão anterior com 179 achados, quase todos corrigidos. O histórico está em `C:\Users\Badillon\AppData\Local\Temp\claude\ab3598edd3592505\12072d58-9644-4475-84e8-2d64ee12d8b1\scratchpad\historico-melhorias.md`. **Não repitas o que lá está como feito.** Se encontrares um ponto "feito" que afinal não está bem, diz isso explicitamente.

## A aplicação a correr (versão de produção, local)
- **https://localhost** (nginx + 2 réplicas da API + web + Postgres + Redis, `docker compose -p curasphere-local`). API em `https://localhost/api/v1`.
- Dados: 16 doentes fictícios, camas, turnos, stock e marcações. São **só dados de teste**.
- Utilizadores: `00001` a `00017`, password `Teste1234!`.
  - 00001 direção; 00002 médico; 00003 enfermeiro; 00004 auxiliar; 00005 técnico de saúde; 00006 farmacêutico; 00007 administrativo; 00008 operacional; 00009 TI; 00010 qualidade; 00011 médico gestor; 00012 cardiologista; 00013 neurologista; 00014 supervisor de enfermagem; 00015 chefe de enfermeiros; 00016 TAE; 00017 técnico de radiologia.
- Portal do doente: `https://localhost/portal/login`, com `doente.teste@curasphere.local` / `Teste1234!`.
- **2FA:** todos os utilizadores têm o segredo TOTP `<TOTP_SECRET_TESTE de seed-test-users.ts>`. Para gerar o código (cada código só se usa uma vez por utilizador):
  `cd C:\Users\Badillon\Projetos\CuraSphere\enfermaria\apps\api && node -e "import('otplib').then(async m=>console.log(await m.generate({secret:'<TOTP_SECRET_TESTE de seed-test-users.ts>'})))"`
- **Fluxo da API:**
  1. `GET /csrf-token`: guarda os cookies; o cookie `csrf-token` vai no cabeçalho `X-CSRF-Token`.
  2. `POST /auth/login {numeroFuncionario,password}`. Se a resposta tiver `mfaPendente`, faz `POST /auth/mfa/verificar {mfaChallengeToken, code}`.
  3. Manda sempre o cabeçalho `Origin: https://localhost`.
  4. Em Node, para o certificado local autoassinado, usa `NODE_TLS_REJECT_UNAUTHORIZED=0`.
- **Limite do nginx:** 5 logins por minuto por endereço. Espera ~13 s entre logins.
- Se tiveres as ferramentas do browser da app (`mcp__Claude_Browser__*`), usa-as num **separador novo** (`tabs_create`). O utilizador pode estar a usar o separador principal. O certificado pode não ser aceite pelo browser da app; nesse caso trabalha pela API e pelo código.

## Regras (obrigatórias)
- **Não alteres código, configuração, `.env*` nem git.** Não faças commits, branches nem pushes. Isto é só revisão.
- Não apagues dados nem corras sementes ou migrações. Podes criar registos clínicos de teste pela app ou pela API.
- Não mostres valores de `.env*` nem segredos nos relatórios.
- Scripts temporários ficam na pasta scratchpad acima, nunca no repositório.
- Escreve em PT-PT.

## Formato do relatório (o teu ficheiro em `enfermaria/docs/revisao-equipa/`)
1. **Resumo**: 5 a 8 linhas e uma nota de 0 a 10 para a tua área, com justificação.
2. **Achados**: uma tabela ou lista numerada. Em cada achado:
   - ID com o prefixo da tua área (ex.: QA-01);
   - **Gravidade**: Crítico / Alto / Médio / Baixo;
   - **Tipo**: Bug / Melhoria / Funcionalidade nova;
   - onde (ficheiro:linha, ecrã ou endpoint);
   - o que se observa e como reproduzir;
   - porque importa (impacto no doente, no profissional ou no hospital);
   - a recomendação concreta;
   - o esforço estimado: S (até 1 dia), M (até 1 semana), L (mais).
3. **Top 5** do que fazer primeiro na tua área.
4. **O que está bem** e não deve ser mexido (curto).

Prefere achados **verificados** (reproduzidos ou lidos no código) a suposições. Se for suposição, marca "(não verificado)". Qualidade acima de quantidade: um achado concreto vale mais que dez genéricos.
