import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits as Permissions } from 'discord.js';
import { UserError } from './domain.js';

export const setupPermissions = Permissions.ManageGuild | Permissions.ManageChannels | Permissions.ManageRoles;
const expiresIn = 10 * 60 * 1000;

export class SetupUI {
  constructor(setup, activate, legacyResources = null) {
    this.setup = setup;
    this.activate = activate;
    this.legacyResources = legacyResources;
    this.plan = null;
    this.applying = false;
  }

  async handle(interaction) {
    if (!interaction.memberPermissions?.has(setupPermissions)) {
      throw new UserError('Necesitas Gestionar servidor, Gestionar canales y Gestionar roles para usar el asistente.');
    }
    if (this.applying) throw new UserError('Ya se está aplicando un plan. Espera a que termine.');
    if (interaction.isChatInputCommand()) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const plan = this.legacyResources
        ? { fingerprint: null, lines: ['La instalación usa los IDs del entorno. El bot comprobará esos recursos y publicará los paneles.'] }
        : await this.setup.inspect();
      const id = interaction.id;
      this.plan = { id, user: interaction.user.id, expiresAt: Date.now() + expiresIn, fingerprint: plan.fingerprint };
      const components = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`thgm:setup:confirm:${id}`).setLabel('Aplicar y publicar').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`thgm:setup:cancel:${id}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
      );
      return interaction.editReply({
        content: ['**Configuración de THGM Forever**', ...plan.lines, 'Al confirmar también se publican los paneles de reglas e inscripción.'].join('\n'),
        components: [components],
      });
    }

    const [, , action, id] = interaction.customId.split(':');
    const plan = this.plan;
    if (!interaction.isButton() || !plan || plan.id !== id || plan.user !== interaction.user.id || plan.expiresAt < Date.now()) {
      throw new UserError('Abre un plan nuevo con /thgm-configurar.');
    }
    this.plan = null;
    if (action === 'cancel') return interaction.update({ content: 'Instalación cancelada.', components: [] });
    if (action !== 'confirm') throw new UserError('Acción de instalación desconocida.');
    this.applying = true;
    try {
      await interaction.update({ content: 'Aplicando el plan de THGM Forever…', components: [] });
      const resources = this.legacyResources ?? await this.setup.apply(plan.fingerprint);
      await this.activate(resources, { publish: true });
      await interaction.editReply({
        content: `THGM Forever está activo. Panel de reglas en <#${resources.rulesChannel}> y panel de inscripción en <#${resources.registrationChannel}>. Publica el texto de tus reglas en el canal de reglas.`,
        components: [],
      });
    } catch (error) {
      if (!interaction.replied) throw error;
      if (!(error instanceof UserError)) console.error('Instalación:', error.message);
      const message = error instanceof UserError ? error.message : 'La instalación se interrumpió. Ejecuta /thgm-configurar para reanudarla.';
      await interaction.editReply({ content: `⚠️ ${message}`, components: [] });
    } finally {
      this.applying = false;
    }
  }
}
