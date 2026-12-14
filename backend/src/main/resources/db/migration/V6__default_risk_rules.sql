-- Rules every new organization starts with: copied at sign-up, then owned by the organization like any other rule
CREATE TABLE default_risk_rules (
    code        varchar(50)   PRIMARY KEY,
    title       varchar(200)  NOT NULL,
    description varchar(2000) NOT NULL,
    severity    varchar(10)   NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'))
);

INSERT INTO default_risk_rules (code, title, description, severity) VALUES
    ('UNLIMITED_LIABILITY', 'Responsabilité illimitée', 'Une partie engage sa responsabilité sans plafond ni exclusion des dommages indirects.', 'CRITICAL'),
    ('UNILATERAL_TERMINATION', 'Résiliation unilatérale', 'Une seule partie peut résilier à tout moment, sans motif ni préavis raisonnable.', 'HIGH'),
    ('LATE_PENALTIES', 'Pénalités élevées', 'Pénalités de retard ou forfaitaires disproportionnées ou non plafonnées.', 'HIGH'),
    ('TACIT_RENEWAL', 'Reconduction tacite', 'Renouvellement automatique sans fenêtre de dénonciation claire.', 'MEDIUM'),
    ('IP_ASSIGNMENT', 'Cession de propriété intellectuelle', 'Cession large ou gratuite des droits de propriété intellectuelle.', 'MEDIUM'),
    ('JURISDICTION', 'Juridiction défavorable', 'Tribunal compétent ou droit applicable éloigné ou défavorable.', 'LOW');

-- organizations created by sign-up before this migration had no rule at all: give them the defaults
INSERT INTO risk_rules (organization_id, code, title, description, severity)
SELECT o.id, d.code, d.title, d.description, d.severity
FROM organizations o CROSS JOIN default_risk_rules d
WHERE NOT EXISTS (SELECT 1 FROM risk_rules r WHERE r.organization_id = o.id);
