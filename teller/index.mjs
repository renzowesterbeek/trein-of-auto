// Ingang op AWS Lambda, met DynamoDB als opslag. Bezoekerscodes en zout krijgen een houdbaarheid van twee dagen.
import { randomBytes } from 'node:crypto';
import { DynamoDBClient, UpdateItemCommand, PutItemCommand, GetItemCommand, QueryCommand } from '@aws-sdk/client-dynamodb';
import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';
import { CognitoIdentityProviderClient, AdminDeleteUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { maak } from './teller.mjs';

const db = new DynamoDBClient({}), TableName = process.env.TABEL, weg = () => ({ N: String(Math.floor(Date.now() / 1000) + 2 * 86400) });
const nieuw = async Item => { try { await db.send(new PutItemCommand({ TableName, Item, ConditionExpression: 'attribute_not_exists(pk)' })); return true; } catch (e) { if (e.name === 'ConditionalCheckFailedException') return false; throw e; } };
const zouten = new Map();
const opslag = {
  async zout(d) {
    if (zouten.has(d)) return zouten.get(d);
    const sleutel = { pk: { S: 'zout' }, sk: { S: d } };
    await nieuw({ ...sleutel, z: { S: randomBytes(24).toString('base64url') }, weg: weg() });
    const z = (await db.send(new GetItemCommand({ TableName, Key: sleutel, ConsistentRead: true }))).Item.z.S;
    zouten.clear(); zouten.set(d, z); return z;
  },
  async aantal(d, w) {
    const r = await db.send(new UpdateItemCommand({ TableName, Key: { pk: { S: `b#${d}` }, sk: { S: w } }, UpdateExpression: 'ADD k :1 SET weg = :w', ExpressionAttributeValues: { ':1': { N: '1' }, ':w': weg() }, ReturnValues: 'UPDATED_NEW' }));
    return +r.Attributes.k.N;
  },
  eerste: (d, w, s) => nieuw({ pk: { S: `b#${d}` }, sk: { S: `${w}#${s}` }, weg: weg() }),
  async tel(d, n) {
    const k = Object.keys(n);
    await db.send(new UpdateItemCommand({ TableName, Key: { pk: { S: 'dag' }, sk: { S: d } }, UpdateExpression: `ADD ${k.map((_, i) => `#${i} :${i}`).join(', ')}`, ExpressionAttributeNames: Object.fromEntries(k.map((x, i) => [`#${i}`, x])), ExpressionAttributeValues: Object.fromEntries(k.map((x, i) => [`:${i}`, { N: String(n[x]) }])) }));
  },
  async leesAccount(w) {
    const x = (await db.send(new GetItemCommand({ TableName, Key: { pk: { S: 'account' }, sk: { S: w } }, ConsistentRead: true }))).Item;
    return !x ? null : x.i ? { i: x.i.S, op: +x.op.N } : { weg: true };
  },
  bewaarAccount: (w, i, op) => db.send(new PutItemCommand({ TableName, Item: { pk: { S: 'account' }, sk: { S: w }, i: { S: i }, op: { N: String(op) } } })),
  wisAccount: (w, tot) => db.send(new PutItemCommand({ TableName, Item: { pk: { S: 'account' }, sk: { S: w }, weg: { N: String(tot) } } })),
  async lees(a, b) {
    const uit = []; let ExclusiveStartKey;
    do {
      const r = await db.send(new QueryCommand({ TableName, KeyConditionExpression: 'pk = :p AND sk BETWEEN :a AND :b', ExpressionAttributeValues: { ':p': { S: 'dag' }, ':a': { S: a }, ':b': { S: b } }, ExclusiveStartKey }));
      for (const x of r.Items) uit.push({ dag: x.sk.S, n: Object.fromEntries(Object.entries(x).filter(([, v]) => v.N).map(([k, v]) => [k, +v.N])) });
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return uit;
  },
};
// De geheimen staan versleuteld in Parameter Store en komen nooit in de code of de instellingen van de functie.
let klaar;
const verwijderLogin = async wie => { try { await new CognitoIdentityProviderClient({}).send(new AdminDeleteUserCommand({ UserPoolId: process.env.ISSUER.split('/').at(-1), Username: wie })); } catch (e) { if (e.name !== 'UserNotFoundException') throw e; } };
const start = async () => maak({ opslag, verwijderLogin, env: { ...process.env, ...JSON.parse((await new SSMClient({}).send(new GetParameterCommand({ Name: process.env.GEHEIMEN, WithDecryption: true }))).Parameter.Value) } });
export const handler = async e => { try { return await (await (klaar ??= start()))(e); } catch (fout) { klaar = undefined; console.error(fout?.name); return { statusCode: 503, body: '' }; } };
