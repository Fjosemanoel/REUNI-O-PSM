# Publicar o PSM Analytics no GitHub Pages

O GitHub Pages publica os arquivos da aplicação. O Supabase já está configurado em js/config.js com a mesma URL, chave publicável e workspace da edição anterior.

## 1. Testar antes de publicar

Salve um backup PSM da base atual. Se a tabela psm_shared_state já existe, utilize a configuração incluída. Em um projeto Supabase novo, execute SUPABASE_SETUP.sql e configure a URL e chave publicável.

## 2. Colocar no GitHub Pages

1. Envie todos os arquivos desta pasta ao repositório, com index.html na raiz publicada.
2. No repositório, abra **Settings > Pages**.
3. Em **Build and deployment**, escolha **Deploy from a branch**.
4. Escolha a branch `main`, pasta `/(root)` e salve.
5. Aguarde o GitHub informar o endereço publicado.

## Como os dados funcionam

- O sistema carrega a base compartilhada antes de liberar o acesso e salva as alterações no Supabase.
- Uma cópia da base local anterior fica disponível em Apresentação pelo comando Baixar cópia anterior no menu de três pontos da sincronização. Se desejar usar essa base, restaure o arquivo PSM com autorização e confirmação.
- Use **Salvar PSM** para criar uma cópia de segurança completa.
- Use **Abrir PSM** com uma conta de e-mail cadastrada pelo administrador para restaurar a base compartilhada.
- Faça uma alteração de teste, aguarde a confirmação de salvamento e confira em outro aparelho.
- Utilize a mesma versão em todos os dispositivos, pois versões antigas desconhecem os novos campos SAP e calendário por ano.
- Limpar os dados do navegador pode apagar a base local; mantenha cópias PSM atualizadas.

## Segurança importante

As contas e sessões existentes são controles locais da interface. As políticas do workspace reutilizado permitem acesso público ao banco; use apenas dados autorizados para esse tipo de compartilhamento. Nunca publique uma chave secret ou service_role.
