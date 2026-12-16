import { describe, expect, it } from 'vitest';

import type { DesktopOperationFailurePresentation } from '../shared/desktopOperationFailure';
import { createDesktopI18n } from '../shared/i18n';
import {
  localizedOperationFailureDetail,
  localizedOperationFailureCompactSummary,
  localizedOperationFailureRecoveryHint,
  localizedOperationFailureSummary,
  localizedOperationFailureTitle,
} from './operationFailureI18n';

describe('operationFailureI18n', () => {
  it('shows the SSH host and measured upload space in the localized failure', () => {
    const failure: DesktopOperationFailurePresentation = {
      code: 'ssh_upload_directory_unavailable', severity: 'error', title: 'SSH Upload Directory Unavailable',
      summary: 'Insufficient space', summary_key: 'progress.sshUploadSpaceSummary',
      detail: '4 KiB / 5 KiB', detail_key: 'progress.sshUploadSpaceDetail', target_label: 'devbox',
    };
    const i18n = createDesktopI18n('zh-CN');
    expect(localizedOperationFailureCompactSummary(i18n, failure)).toBe('“devbox”的临时目录空间不足，无法上传运行时安装包。');
    expect(localizedOperationFailureDetail(i18n, failure)).toBe('可用空间 / 安装包大小：4 KiB / 5 KiB');
  });

  it('explains SSH authentication rejection and password retry in Chinese', () => {
    const failure = { code: 'ssh_authentication_failed', severity: 'error', title: 'SSH Authentication Failed',
      summary: 'SSH authentication failed.', target_label: 'orange' } as DesktopOperationFailurePresentation;
    const i18n = createDesktopI18n('zh-CN');
    expect(localizedOperationFailureTitle(i18n, failure)).toBe('SSH 身份验证失败');
    expect(localizedOperationFailureSummary(i18n, failure)).toBe('“orange”拒绝了 SSH 登录凭据。');
    expect(localizedOperationFailureRecoveryHint(i18n, failure)).toContain('密码');
  });
  it('provides a canonical compact summary while retaining raw text for technical disclosure', () => {
    const failure: DesktopOperationFailurePresentation = {
      code: 'operation_failed',
      severity: 'error',
      title: 'Operation failed',
      summary: 'raw multiline failure detail',
    };

    expect(localizedOperationFailureCompactSummary(createDesktopI18n('zh-CN'), failure))
      .toBe('Desktop 未能完成此操作。');
    expect(localizedOperationFailureSummary(createDesktopI18n('zh-CN'), failure))
      .toBe('raw multiline failure detail');
  });

  it('localizes Gateway package preparation failures', () => {
    const failure: DesktopOperationFailurePresentation = {
      code: 'gateway_package_prepare_failed',
      severity: 'error',
      title: 'Gateway package failed',
      summary: 'raw summary',
      target_label: 'linux/amd64 Redeven Gateway package',
    };

    expect(localizedOperationFailureTitle(createDesktopI18n('en-US'), failure)).toBe('Gateway Package Preparation Failed');
    expect(localizedOperationFailureSummary(createDesktopI18n('en-US'), failure)).toBe('Prepare Gateway package did not complete.');
    expect(localizedOperationFailureTitle(createDesktopI18n('zh-CN'), failure)).toBe('网关包准备失败');
    expect(localizedOperationFailureSummary(createDesktopI18n('zh-CN'), failure)).toBe('准备网关包未完成。');
  });

  it('shows the Runtime-reported SSH startup reason without classifying the report as invalid', () => {
    const failure: DesktopOperationFailurePresentation = {
      code: 'ssh_runtime_launch_failed',
      severity: 'error',
      title: 'SSH Runtime Start Failed',
      title_key: 'progress.runtimeStartFailedTitle',
      summary: 'admission failed',
      detail: 'directory capability metadata',
      detail_key: 'progress.sshRuntimeReportedStartupFailureDetail',
      target_label: 'orange',
    };

    expect(localizedOperationFailureDetail(createDesktopI18n('en-US'), failure))
      .toBe('Runtime reported: directory capability metadata');
    expect(localizedOperationFailureDetail(createDesktopI18n('zh-CN'), failure))
      .toBe('运行时报告：directory capability metadata');
  });

  it.each([
    'runtime_package_prepare_failed',
    'redevplugin_release_asset_forbidden',
    'redevplugin_release_asset_unavailable',
    'redevplugin_release_asset_timeout',
  ] as const)('localizes Runtime package failure %s in English and Chinese', (code) => {
    const failure: DesktopOperationFailurePresentation = {
      code,
      severity: 'error',
      title: 'raw title',
      summary: 'raw summary',
      detail: 'raw detail',
      recovery_hint: 'raw recovery',
      target_label: 'target',
    };
    for (const locale of ['en-US', 'zh-CN'] as const) {
      const i18n = createDesktopI18n(locale);
      expect(localizedOperationFailureTitle(i18n, failure)).not.toBe('raw title');
      expect(localizedOperationFailureSummary(i18n, failure)).not.toBe('raw summary');
      expect(localizedOperationFailureDetail(i18n, failure)).not.toBe('');
      expect(localizedOperationFailureRecoveryHint(i18n, failure)).not.toBe('');
    }
  });

  it.each([
    ['reinstall_direct_channel_failed', 'Redeven 直连失败', 'Desktop 无法打开到“gzcom”的已确认直连通道。'],
    ['reinstall_package_batch_failed', 'Redeven 运行时软件包准备失败', 'Desktop 无法为“gzcom”准备并校验运行时软件包。'],
    ['reinstall_filesystem_failed', '无法替换 Redeven 目标目录', '操作系统拒绝替换“gzcom”上已确认的精确 Redeven 根目录。'],
    ['reinstall_runtime_install_failed', '新运行时安装失败', 'Desktop 无法在“gzcom”上安装已校验的运行时软件包。'],
    ['reinstall_runtime_start_failed', '新运行时启动失败', '“gzcom”上全新安装的运行时未能启动。'],
    ['reinstall_runtime_verification_failed', '新运行时验证失败', 'Desktop 无法确认“gzcom”上只有一个已就绪的当前运行时进程。'],
    ['reinstall_runtime_access_failed', '新运行时访问验证失败', 'Desktop 无法验证“gzcom”上的 bridge、Catalog 和 Local UI。'],
    ['runtime_access_verification_failed', '运行时访问验证失败', 'Desktop 无法验证“gzcom”上的 bridge 和 Local UI。'],
  ] as const)('localizes structured reinstall failure %s', (code, title, summary) => {
    const failure: DesktopOperationFailurePresentation = {
      code,
      severity: 'error',
      title: 'raw title',
      summary: 'raw summary',
      target_label: 'gzcom',
    };
    const i18n = createDesktopI18n('zh-CN');
    expect(localizedOperationFailureTitle(i18n, failure)).toBe(title);
    expect(localizedOperationFailureSummary(i18n, failure)).toBe(summary);
  });

  it.each([
    {
      locale: 'en-US' as const,
      code: 'ssh_connection_interrupted' as const,
      title: 'SSH Connection Interrupted',
      summary: 'Desktop connected to "los", but the reusable SSH connection ended before the operation completed.',
      detail: 'The SSH control connection was no longer healthy after a remote command failed.',
      recovery: 'Check the network, VPN, and SSH service on the host, then retry the operation explicitly.',
    },
    {
      locale: 'zh-CN' as const,
      code: 'ssh_connection_interrupted' as const,
      title: 'SSH 连接已中断',
      summary: 'Desktop 已连接到“los”，但可复用的 SSH 连接在操作完成前已断开。',
      detail: '远程命令失败后，SSH 控制连接已不再正常。',
      recovery: '请检查网络、VPN 和主机上的 SSH 服务状态，然后手动重试该操作。',
    },
    {
      locale: 'en-US' as const,
      code: 'ssh_upload_directory_unavailable' as const,
      title: 'SSH Upload Directory Unavailable',
      summary: 'Desktop could not create a private SSH upload directory on "los".',
      detail: 'The SSH connection is still active, but the host could not create a private directory under $TMPDIR or /tmp.',
      recovery: 'Check free disk space, user quota, and write permissions for $TMPDIR or /tmp, then retry.',
    },
    {
      locale: 'zh-CN' as const,
      code: 'ssh_upload_directory_unavailable' as const,
      title: 'SSH 上传目录不可用',
      summary: 'Desktop 无法在“los”上创建私有 SSH 上传目录。',
      detail: 'SSH 连接仍然正常，但主机无法在 $TMPDIR 或 /tmp 下创建私有目录。',
      recovery: '请检查可用磁盘空间、用户配额，以及 $TMPDIR 或 /tmp 的写入权限，然后重试。',
    },
  ])('localizes every field of $code for $locale', ({ locale, code, title, summary, detail, recovery }) => {
    const failure: DesktopOperationFailurePresentation = {
      code,
      severity: 'error',
      title: 'raw title',
      summary: 'raw summary',
      detail: 'raw detail',
      recovery_hint: 'raw recovery',
      target_label: 'los',
    };
    const i18n = createDesktopI18n(locale);

    expect(localizedOperationFailureTitle(i18n, failure)).toBe(title);
    expect(localizedOperationFailureSummary(i18n, failure)).toBe(summary);
    expect(localizedOperationFailureDetail(i18n, failure)).toBe(detail);
    expect(localizedOperationFailureRecoveryHint(i18n, failure)).toBe(recovery);
  });
  it('localizes workload confirmation without exposing raw process inventory errors', () => {
    const failure: DesktopOperationFailurePresentation = {
      code: 'confirmation_required',
      severity: 'warning',
      title: 'Runtime Confirmation Required',
      summary: 'raw summary',
      summary_key: 'progress.runtimeConfirmationRequiredSummary',
      detail: 'runtime_inventory_changed: pid changed',
      detail_key: 'progress.runtimeConfirmationRequiredDetail',
      recovery_hint: 'raw recovery',
      recovery_hint_key: 'progress.runtimeConfirmationRequiredRecoveryHint',
    };
    const i18n = createDesktopI18n('zh-CN');

    expect(localizedOperationFailureTitle(i18n, failure)).toBe('需要重新确认运行时');
    expect(localizedOperationFailureSummary(i18n, failure)).toContain('工作负载');
    expect(localizedOperationFailureDetail(i18n, failure)).not.toContain('pid changed');
    expect(localizedOperationFailureRecoveryHint(i18n, failure)).toContain('重新确认');
  });

  it('localizes protected local transport failures without asking users to disable network software', () => {
    const failure: DesktopOperationFailurePresentation = {
      code: 'environment_open_failed',
      severity: 'error',
      title: 'Environment Open Failed',
      title_key: 'progress.environmentOpenFailedTitle',
      summary: 'Desktop could not open "Local Environment".',
      summary_key: 'progress.environmentOpenFailedSummary',
      detail: 'raw transport detail',
      detail_key: 'progress.environmentOpenLocalTransportDetail',
      recovery_hint: 'raw recovery',
      recovery_hint_key: 'progress.environmentOpenLocalTransportRecoveryHint',
      target_label: '本地环境',
    };

    const localized = createDesktopI18n('zh-CN');
    expect(localizedOperationFailureDetail(localized, failure)).toContain('受保护本地连接');
    expect(localizedOperationFailureRecoveryHint(localized, failure)).toContain('无需关闭 VPN、Tailscale 或代理软件');
  });
});
