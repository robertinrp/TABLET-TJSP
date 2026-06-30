# TJSP Pirituba RP - Site para GitHub Pages

Aplicação estática em HTML, CSS e JavaScript puro, conectada ao Supabase para autenticação Google, PostgreSQL, RLS e Realtime.

## Publicar no GitHub Pages

1. Crie um repositório no GitHub.
2. Envie todos os arquivos desta pasta para a raiz do repositório.
3. No GitHub, acesse `Settings` -> `Pages`.
4. Em `Build and deployment`, escolha `Deploy from a branch`.
5. Selecione a branch `main` e a pasta `/root`.
6. Salve e aguarde o link do GitHub Pages ficar disponível.

## Configurar Supabase

1. Crie um projeto em https://supabase.com.
2. Em `Authentication` -> `Providers`, ative `Google`.
3. Em `Authentication` -> `URL Configuration`, adicione a URL do GitHub Pages em `Site URL` e `Redirect URLs`.
4. No SQL Editor do Supabase, execute:
   `supabase/migrations/001_initial_schema.sql`
5. Copie `supabase-config.example.js` para `supabase-config.js`.
6. Preencha:
   - `url`: Project URL do Supabase.
   - `anonKey`: chave `anon public` do Supabase.

O arquivo `.env.example` fica como referência para quem usar CLI ou deploy com variáveis de ambiente.

## Primeiro administrador

Todo usuário novo entra como `Cidadão`. Depois que o primeiro usuário entrar com Google, promova esse usuário no SQL Editor:

```sql
update public.users
set role = 'Administrador'
where email = 'seu-email@gmail.com';
```

## Recursos

- Login com Google via Supabase Auth.
- Sessão persistida.
- Registro automático na tabela `users`.
- Cargo padrão `Cidadão`.
- Painel de Administração somente para `Administrador`.
- Alteração de cargo, bloqueio, desbloqueio e exclusão de perfis.
- Dados compartilhados em PostgreSQL.
- Realtime em processos, alvarás, porte, cartório, diário, fases e usuários.
- RLS e policies no banco.
- Sem `localStorage` para dados dos módulos.

Observação: excluir usuário pelo painel remove o perfil em `public.users`. Para remover também a conta em `auth.users`, use o painel do Supabase ou uma Edge Function com Service Role.
