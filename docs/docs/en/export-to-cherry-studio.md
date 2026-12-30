# Export API credentials to Cherry Studio

> Export a saved provider address and API key from All API Hub, then add a model and start chatting in Cherry Studio Desktop.

This guide uses a service that supports OpenAI Chat Completions. The steps and screenshots are based on All API Hub 4.17.0 and Cherry Studio 2.2.12. Lab Qwen is a local example. Use your own provider address and API key. API tests, connection checks, and chats may use credits.

## Before you start

[Install All API Hub](./get-started.md) and Cherry Studio Desktop on the same computer. Have the Base URL and API key from your provider ready.

## Save and test your credential

1. Open the All API Hub settings and select [**API Credential Library**](./api-credential-profiles.md) in the sidebar. You can reuse a saved credential. To create one, click **Add API credential**, enter a name, select **OpenAI-compatible**, enter the Base URL and API key, and save.
2. Click **Test API** on the credential card. Run **Model list**, select the model you want, then run **Text generation**. Note which model returns a reply so you can add it in Cherry Studio.

If you get a `401`, close the test window, edit the credential, and check the key, Base URL, and API type. Save and try again.

## Import into Cherry Studio

::: warning The import link contains your API key
Only allow a trusted copy of Cherry Studio Desktop to open the import link. Keep the link out of chats, logs, and issue reports.
:::

1. Click the **Export** icon (up arrow) at the bottom right of the same credential card. Under **Chat clients**, select **Use in Cherry Studio**.

   ![Credential card export menu with Use in Cherry Studio listed first under Chat clients](../static/image/en/export-to-cherry-studio/all-api-hub-export-menu.png)

2. If your browser asks to open Cherry Studio, allow it for this attempt.
3. In Cherry Studio, review the **Provider Name**, **Provider ID**, and **Base URL**. Verify where the key will be sent, then click **Add**. If you cancel in your browser or Cherry Studio, you can export again from the credential card.

::: tip If the provider ID already exists
**Merge** is selected by default. It adds the API key and keeps the existing name and endpoint. **Replace** overwrites the name and endpoint with the imported values. To create a separate provider, change the **Provider ID**. Click **Add** if you use a new API key or a new provider ID. If the provider already has the same key, click **Confirm**.

If the same key already exists and **Confirm** is disabled, click **Cancel** and use the existing provider.
:::

## Add a model and try it in chat

1. In Cherry Studio, open **Settings → Model Provider** and select the imported provider. A new provider uses OpenAI Chat Completions. The key is saved and the model list is empty.

   ![The Lab Qwen provider in Cherry Studio with a saved key and Sync models beside the empty model list](../static/image/en/export-to-cherry-studio/all-api-hub-provider-en.webp)

2. Click **Sync models**, find the model you tested, click **+** on its row, then close the list. If your provider does not list models, click **+** next to **Sync models** and fill out the form with the model ID from your provider.
3. If the provider switch at the top right is still off, turn it on. Click **Model Check**, check the model, then click **Start** and wait for “Connection successful”.
4. In chat, click the model name or **Select Model** below the message box. Choose the model under your imported provider, send “Reply with exactly: OK”, and check for a reply.

## Troubleshooting

### The browser does not open Cherry Studio

Check that the desktop app is installed and the browser can open the `cherrystudio://` protocol. You can start Cherry Studio manually before retrying the export. If the link still fails, follow Cherry Studio’s [custom provider guide](https://cherryai.com/docs/en/pre-basic/providers/zi-ding-yi-fu-wu-shang/) to enter the provider address and key manually, then follow the steps above to add a model.

### The model check passes, but chat asks me to sign in to CherryAI

Check the model selected below the message box. If it belongs to CherryAI, switch to the model under your imported provider. In the local example, select Qwen2.5 0.5b Instruct under Lab Qwen.

## Related documentation

- [API Credential Library](./api-credential-profiles.md)
- [Quick Export Site Configuration](./quick-export.md)
