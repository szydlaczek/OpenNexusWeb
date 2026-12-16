"""Use the local service identity only for Directory setup and smoke fixtures."""
import http.client
import json
import ssl
import sys
from pathlib import Path
from urllib.parse import urlencode

state = Path(sys.argv[1]).resolve()
staging = state.name.startswith('web-staging.')
if state.parent != Path('/tmp') or not (staging or state.name.startswith('web02.')):
    raise SystemExit('Use the disposable dev/start.sh stack.')
realm = json.loads((state / 'web-realm.json').read_text())
client = realm['clients'][1]
tenant = client['protocolMappers'][1]['config']['claim.value']
reader, = (user['id'] for user in realm['users'] if user['username'] == 'dev')
admin, = (user['id'] for user in realm['users'] if user['username'] == 'demo-admin')
issuer = 'https://127.0.0.1:18443/auth/realms/web' if staging else 'https://localhost:8443/realms/web'

kc = http.client.HTTPSConnection('127.0.0.1' if staging else 'localhost', 8443, context=ssl.create_default_context(cafile=str(state / 'tls.crt')))
kc.request('POST', ('/auth' if staging else '') + '/realms/web/protocol/openid-connect/token',
           urlencode(dict(grant_type='client_credentials', client_id='bootstrap', client_secret=client['secret'])),
           {'Content-Type': 'application/x-www-form-urlencoded'})
token = json.load(kc.getresponse())['access_token']


def api(path, data, method='POST'):
    conn = http.client.HTTPConnection('127.0.0.1', 5080)
    conn.request(method, '/api/' + path, json.dumps(data) if data is not None else None,
                 {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    result = conn.getresponse()
    if result.status not in (200, 201):
        raise SystemExit(f'{method} {path} failed ({result.status})')
    return json.load(result)


if staging and sys.argv[2:] not in ([], ['deny']):
    raise SystemExit('Unsupported staging fixture.')
if staging and len(sys.argv) == 2:
    api('tenants', dict(id=tenant, name='Staging Test'))
    role = api('roles', dict(name='Creator', permissions=['customers.read', 'customers.create']))
    api('memberships', dict(issuer=issuer, subject=reader, displayName='Dev', roleIds=[role['id']]))
    (state / 'role').write_text(role['id'])
elif len(sys.argv) == 2:
    api('tenants', dict(id=tenant, name='Web Demo'))
    # Only the newly created demo tenant, before any custom roles exist.
    owner, = (role for role in api('roles', None, 'GET')['items'] if role['isOwner'])
    api('memberships', dict(issuer=issuer, subject=admin, displayName='Demo Owner', roleIds=[owner['id']]))
    role = api('roles', dict(name='Reader', permissions=['customers.read']))
    api('memberships', dict(issuer=issuer, subject=reader, displayName='Dev', roleIds=[role['id']]))
    api('customers', dict(name='Demo Web', status='Lead', customFields={}))
    (state / 'role').write_text(role['id'])
elif sys.argv[2] == 'contact-edit-fixture':
    demo = api('customers?search=Demo', None, 'GET')['items'][0]
    api('custom-field-definitions', dict(entityType='contacts.contact', key='region', type='Text',
        configuration=dict(label='Region')))
    api('custom-field-definitions', dict(entityType='contacts.contact', key='restricted', type='Text',
        configuration=dict(label='Restricted', readPermission='metadata.fields.read')))
    contact = api('contacts', dict(customerId=demo['id'], firstName='Karol', lastName='Zulu', isActive=False,
        email='office@example.test', phone='123', jobTitle='Manager',
        customFields={'region': 'east', 'restricted': 'sample'}))
    print(contact['id'])
elif sys.argv[2] == 'search-fixture':
    api('contacts', dict(firstName='Iga', lastName='Zwolna', email='iga@example.test', phone='456',
        jobTitle='Manager', customFields={'region': 'west', 'restricted': 'private'}))
    company = api('customers', dict(name='Łódź Serwis', email='office@example.test', status='Active'))
    api('contacts', dict(customerId=company['id'], firstName='Ewa', lastName='Serwis',
                         email='ewa@example.test'))
elif sys.argv[2] == 'verify-standalone':
    contact, = api('contacts?search=Zwolna', None, 'GET')['items']
    if contact['customerId'] is not None or contact['customFields'] != {'region': 'west', 'restricted': 'private'}:
        raise SystemExit('Unexpected standalone contact link or custom fields')
elif sys.argv[2] == 'hidden-fixture':
    api('custom-field-definitions', dict(entityType='customers.customer', key='probe', type='Text',
        configuration=dict(label='Disposable probe', readPermission='metadata.fields.read')))
    api('custom-field-definitions', dict(entityType='customers.customer', key='visible', type='Text',
        configuration=dict(label='Visible field')))
    customer = api('customers', dict(name='Paging 25', status='Inactive',
        customFields={'probe': 'restricted-value', 'visible': 'visible-value'}))
    print(customer['id'])
elif sys.argv[2] == 'contact-activity-fixture':
    contacts = api('contacts?page=2&pageSize=20', None, 'GET')['items']
    target, = (item for item in contacts if item['email'] == 'maria@example.test')
    for number in range(1, 22):
        api('activities', dict(contactId=target['id'], subject=f'Linked {number:02}',
                               kind='Task' if number <= 20 else 'Note',
                               status='InProgress' if number == 1 else 'Planned',
                               dueAt=f'2031-01-{number:02}T10:00:00Z'))
elif sys.argv[2] == 'required-activity-field':
    api('custom-field-definitions', dict(entityType='activities.activity', key='reason', type='Text',
        configuration=dict(label='Reason', required=True)))
elif sys.argv[2] in ('deny', 'allow', 'contacts-reader', 'contacts-only', 'contacts-creator', 'contacts-editor',
                     'activities-reader', 'activities-completer', 'activities-only', 'activities-writer', 'activities-without-customer',
                     'writer-fixture', 'field-reader-fixture', 'contact-activities-reader', 'contact-activity-creator',
                     'opportunities-reader', 'pipelines-reader', 'sales-reader', 'opportunity-creator', 'opportunity-updater', 'opportunity-reopener'):
    path = 'roles/' + (state / 'role').read_text()
    current = api(path, None, 'GET')
    permissions = [] if sys.argv[2] == 'deny' else ['customers.read']
    if sys.argv[2] in ('activities-completer', 'activities-only', 'activities-without-customer', 'contacts-only', 'contacts-creator', 'contacts-editor'):
        permissions.remove('customers.read')
    if sys.argv[2] in ('opportunity-updater', 'opportunity-reopener'):
        permissions = ['sales.opportunities.read', 'sales.opportunities.update']
        if sys.argv[2] == 'opportunity-reopener':
            permissions.append('sales.pipelines.read')
    if sys.argv[2] == 'opportunity-creator':
        permissions = ['sales.opportunities.create', 'sales.pipelines.read']
    if sys.argv[2] == 'sales-reader':
        permissions = ['sales.pipelines.read', 'sales.opportunities.read']
    if sys.argv[2] == 'pipelines-reader':
        permissions = ['sales.pipelines.read']
    if sys.argv[2] == 'opportunities-reader':
        permissions = ['sales.opportunities.read']
    if sys.argv[2] == 'contact-activity-creator':
        permissions = ['contacts.read', 'activities.create']
    if sys.argv[2] == 'contact-activities-reader':
        permissions = ['contacts.read', 'activities.read']
    if sys.argv[2] == 'activities-completer':
        permissions.append('activities.update')
    if sys.argv[2] in ('activities-writer', 'activities-without-customer'):
        permissions.append('activities.create')
    if sys.argv[2] in ('activities-reader', 'activities-completer', 'activities-only', 'activities-writer', 'activities-without-customer'):
        permissions.append('activities.read')
    if sys.argv[2] in ('contacts-reader', 'contacts-only', 'contacts-creator', 'contacts-editor'):
        permissions.append('contacts.read')
    if sys.argv[2] == 'contacts-editor':
        permissions.append('contacts.update')
    if sys.argv[2] == 'contacts-creator':
        permissions.append('contacts.create')
    if sys.argv[2] in ('writer-fixture', 'field-reader-fixture'):
        permissions.extend(['customers.create', 'customers.update'])
    if sys.argv[2] == 'field-reader-fixture':
        permissions.append('metadata.fields.read')
    api(path, dict(name='Writer' if 'customers.update' in permissions else 'Reader',
                   expectedVersion=current['version'], permissions=permissions), 'PUT')
elif sys.argv[2] == 'paging-fixture':
    for number in range(1, 23):
        api('customers', dict(name=f'Paging {number:02}', status='Active' if number <= 21 else 'Inactive',
                              customFields={}))
elif sys.argv[2] == 'contacts-fixture':
    demo = api('customers?search=Demo', None, 'GET')['items'][0]
    second = api('customers', dict(name='Second Web', status='Active', customFields={}))
    for number in range(1, 22):
        api('contacts', dict(customerId=demo['id'], firstName='Anna', lastName=f'Test {number:02}',
                             email='long.address.for.mobile.layout@example.test', customFields={}))
    api('contacts', dict(customerId=second['id'], firstName='Jan', lastName='Drugi', customFields={}))
elif sys.argv[2] == 'closing-fixture':
    api('custom-field-definitions', dict(entityType='sales.opportunity', key='marker', type='Text',
        configuration=dict(label='Marker')))
    demo = api('customers?search=Demo', None, 'GET')['items'][0]
    contact = api('contacts?customerId=' + demo['id'], None, 'GET')['items'][0]
    pipeline = api('sales/pipelines', None, 'GET')['items'][0]
    for title in ['Linked sale', 'Second sale']:
        api('sales/opportunities', dict(title=title, description='Keep this description',
            customerId=demo['id'], contactId=contact['id'], pipelineId=pipeline['id'], stageId=pipeline['stages'][0]['id'],
            amount=432.19, currency='PLN', expectedCloseOn='2028-01-01', customFields={'marker': 'retain'}))
elif sys.argv[2] == 'activities-fixture':
    api('custom-field-definitions', dict(entityType='activities.activity', key='marker', type='Text',
        configuration=dict(label='Marker')))
    demo = api('customers?search=Demo', None, 'GET')['items'][0]
    second = api('customers?search=Second', None, 'GET')['items'][0]
    contact = api('contacts?customerId=' + demo['id'], None, 'GET')['items'][0]
    boundary = {2: '2030-01-02T23:59:59.999999Z', 3: '2030-01-03T00:00:00Z'}
    for number in range(1, 22):
        api('activities', dict(customerId=demo['id'], subject=f'Task {number:02}', kind='Task',
                               status='InProgress' if number == 21 else 'Planned',
                               dueAt=boundary.get(number, f'2030-01-{number:02}T12:30:00+02:00'),
                               description='Preserved text' if number == 2 else None,
                               customFields={'marker': 'retain'} if number == 2 else {}))
    api('activities', dict(customerId=demo['id'], subject='Direct note', kind='Note', status='InProgress',
                           description='Pierwszy wiersz\n<b>Drugi wiersz</b>'))
    api('activities', dict(contactId=contact['id'], subject='Contact only', kind='Note', status='Planned'))
    api('activities', dict(customerId=second['id'], subject='Second call', kind='Call', status='Planned'))
elif sys.argv[2] == 'isolation-fixture':
    # Only the smoke stack. No token issued by this realm selects the second tenant.
    import subprocess
    import uuid
    other = str(uuid.uuid4())
    api('tenants', dict(id=other, name='Isolation fixture'))
    foreign = str(uuid.uuid4())
    foreign_activity = str(uuid.uuid4())
    foreign_opportunity = str(uuid.uuid4())
    project = 'web02-' + state.suffix[1:].lower()
    subprocess.run(['docker', 'exec', '-i', project + '-postgres-1', 'psql', '-v', 'ON_ERROR_STOP=1',
                    '-U', 'postgres', '-d', 'web'], check=True, text=True, input=f"""
        INSERT INTO customers.customers ("Id","Name","Status","CustomFields","TenantId","CreatedAt","UpdatedAt")
        VALUES ('{foreign}','Foreign fixture','Lead','{{}}','{other}',now(),now());
        INSERT INTO contacts.contacts ("Id","FirstName","LastName","CustomerId","IsActive","Version",
                                       "CustomFields","TenantId","CreatedAt","UpdatedAt")
        VALUES (gen_random_uuid(),'Foreign','Contact','{foreign}',true,1,'{{}}','{other}',now(),now());
        INSERT INTO activities.activities ("Id","Subject","Kind","Status","CustomerId","Version",
                                           "CustomFields","TenantId","CreatedAt","UpdatedAt")
        VALUES ('{foreign_activity}','Foreign task','Task','Planned','{foreign}',1,'{{}}','{other}',now(),now());

        WITH pipelines AS (
            INSERT INTO sales.pipelines ("Id","Name","NormalizedName","IsActive","Version","CreatedAt","UpdatedAt","TenantId")
            SELECT gen_random_uuid(),CASE WHEN company = '{other}' THEN 'Foreign pipeline' ELSE 'Demo' END,
                CASE WHEN company = '{other}' THEN 'FOREIGN PIPELINE' ELSE 'DEMO' END,true,1,now(),now(),company
            FROM (VALUES ('{uuid.UUID(tenant)}'::uuid), ('{other}'::uuid)) AS companies(company)
            RETURNING "TenantId","Id"
        ), stages AS (
            INSERT INTO sales.stages ("Id","PipelineId","Name","Position","Probability","IsActive","CreatedAt","UpdatedAt","TenantId")
            SELECT gen_random_uuid(),"Id",'Initial',1,50,true,now(),now(),"TenantId" FROM pipelines
            RETURNING "TenantId","PipelineId","Id"
        )
        INSERT INTO sales.opportunities ("Id","Title","Description","PipelineId","StageId","Amount","Currency","Probability",
            "Status","ExpectedCloseOn","ClosedAt","LostReason","Version","CustomFields","CreatedAt","UpdatedAt","TenantId")
        SELECT CASE WHEN "TenantId" = '{other}' THEN '{foreign_opportunity}'::uuid ELSE gen_random_uuid() END,
            CASE WHEN "TenantId" = '{other}' THEN 'Foreign deal' ELSE 'Demo deal ' || n END,
            CASE WHEN n = 21 THEN 'Demo <b>text</b>' END,
            "PipelineId","Id",100,'PLN',
            CASE WHEN "TenantId" = '{other}' THEN 0 WHEN n = 22 THEN 100 ELSE 50 END,
            CASE WHEN "TenantId" = '{other}' THEN 'Lost' WHEN n = 22 THEN 'Won' ELSE 'Open' END,
            date '2030-01-01' + n, CASE WHEN "TenantId" = '{other}' OR n = 22 THEN now() END,
            CASE WHEN "TenantId" = '{other}' THEN 'Fixture' END,1,'{{}}',now(),now(),"TenantId"
        FROM stages CROSS JOIN generate_series(1, 22) AS numbers(n)
        WHERE "TenantId" <> '{other}' OR n = 1;

        WITH extra AS (
            INSERT INTO sales.pipelines ("Id","Name","NormalizedName","IsActive","Version","CreatedAt","UpdatedAt","TenantId")
            SELECT gen_random_uuid(),'Local ' || lpad(n::text,2,'0'),'LOCAL ' || lpad(n::text,2,'0'),
                n < 20,1,now(),now(),'{uuid.UUID(tenant)}' FROM generate_series(1,20) AS numbers(n)
            RETURNING "TenantId","Id"
        )
        INSERT INTO sales.stages ("Id","PipelineId","Name","Position","Probability","IsActive","CreatedAt","UpdatedAt","TenantId")
        SELECT gen_random_uuid(),"Id",label,ordinal,probability,true,now(),now(),"TenantId"
        FROM extra CROSS JOIN (VALUES ('Agreement',2,80),('Review',1,30)) AS steps(label,ordinal,probability);

        UPDATE sales.opportunities o SET "PipelineId" = p."Id", "StageId" = s."Id"
        FROM sales.pipelines p JOIN sales.stages s ON s."PipelineId" = p."Id" AND s."TenantId" = p."TenantId"
        WHERE p."TenantId" = '{uuid.UUID(tenant)}' AND p."Name" = 'Local 20' AND s."Position" = 2
            AND o."TenantId" = p."TenantId" AND o."Title" = 'Demo deal 22';

    """)
    (state / 'foreign-opportunity').write_text(foreign_opportunity)
    (state / 'foreign-activity').write_text(foreign_activity)
    (state / 'foreign-tenant').write_text(other)
    (state / 'foreign-customer').write_text(foreign)
