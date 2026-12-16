"""Generate an ephemeral local realm. Run in a private directory outside git."""
import json
import secrets
import uuid
from pathlib import Path

staging = Path.cwd().name.startswith('web-staging.')
if Path.cwd().parent != Path("/tmp") or not (staging or Path.cwd().name.startswith("web02.")):
    raise SystemExit("Run dev/start.sh to generate credentials outside the checkout.")

tenant = str(uuid.uuid4())
reader = str(uuid.uuid4())
provisioner = str(uuid.uuid4())
admin = str(uuid.uuid4())
admin_password = secrets.token_hex(16)
password = secrets.token_hex(16)
secret = secrets.token_hex(32)
origin = 'https://127.0.0.1:18443' if staging else 'http://127.0.0.1:4200'
mappers = [
    dict(name='api', protocol='openid-connect', protocolMapper='oidc-audience-mapper',
         config={'included.custom.audience': 'opennexus-api', 'access.token.claim': 'true'}),
    dict(name='company', protocol='openid-connect', protocolMapper='oidc-hardcoded-claim-mapper',
         config={'claim.name': 'tenant_id', 'claim.value': tenant, 'jsonType.label': 'String',
                 'access.token.claim': 'true', 'id.token.claim': 'false'}),
]
spa = dict(clientId='web', publicClient=True, standardFlowEnabled=True, implicitFlowEnabled=False,
           directAccessGrantsEnabled=False, redirectUris=[origin + '/callback'], webOrigins=[origin],
           attributes={'pkce.code.challenge.method': 'S256', 'post.logout.redirect.uris': origin + '/customers'},
           protocolMappers=mappers)
bootstrap = dict(clientId='bootstrap', publicClient=False, serviceAccountsEnabled=True,
                 standardFlowEnabled=False, directAccessGrantsEnabled=False, secret=secret,
                 protocolMappers=mappers)
realm = dict(realm='web', enabled=True, registrationAllowed=False, loginWithEmailAllowed=True,
             clients=[spa, bootstrap], users=[
                 dict(id=provisioner, username='service-account-bootstrap', serviceAccountClientId='bootstrap', enabled=True),
                 dict(id=reader, username='dev', firstName='Local', lastName='Reader', enabled=True,
                      email='dev@example.test', emailVerified=True,
                      credentials=[dict(type='password', value=password, temporary=False)]),
                 dict(id=admin, username='demo-admin', firstName='Demo', lastName='Owner', enabled=True,
                      email='admin@example.test', emailVerified=True,
                      credentials=[dict(type='password', value=admin_password, temporary=False)])])
Path('web-realm.json').write_text(json.dumps(realm))
Path('password').write_text(password)
Path('admin-password').write_text(admin_password)
Path('env').write_text(f"""LOCAL_PASSWORD={secrets.token_hex(24)}
Directory__ProvisioningAdministrators__0__Subject={provisioner}
""")
