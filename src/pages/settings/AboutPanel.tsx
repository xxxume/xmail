// 关于：版本、技术栈、数据与安全说明
import { useI18n } from '../../i18n';
import { Icon } from '../../components/Icon';
import { Card } from '../../components/ui';
import { PanelHeader, type PanelProps } from './common';

const VERSION = '1.0.0';

export function AboutPanel(_props: PanelProps) {
  const { t } = useI18n();

  return (
    <>
      <PanelHeader title={t('aboutTitle')} desc={t('aboutDesc')} />

      <Card>
        <div className="about-hero">
          <div className="brand-logo large">
            <Icon name="mail" size={24} />
          </div>
          <div>
            <div className="about-name">xmail</div>
            <div className="about-version">
              {t('version')} {VERSION}
            </div>
          </div>
        </div>
      </Card>

      <Card title={t('techStack')}>
        <div className="about-text">{t('techStackValue')}</div>
      </Card>

      <Card title={t('dataTitle')}>
        <div className="about-text">{t('dataDesc')}</div>
      </Card>

      <Card title={t('securityTitle')}>
        <div className="about-text">{t('securityDesc')}</div>
      </Card>

      <div className="about-footer">{t('aboutFooter')}</div>
    </>
  );
}
