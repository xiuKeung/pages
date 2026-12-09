const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = {
  location: { protocol: 'file:' }, URL,
  window: { dispatchEvent() {} }, CustomEvent: class {},
  fetch: async () => { throw new Error('offline test'); },
  console: { warn() {} }
};
vm.createContext(context);
for (const file of ['official-district-data.js', 'data-loader.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
}
const search = context.SchoolHomeSearch;

test('拆分名单，保留括号别名和分期枚举', () => {
  assert.deepEqual(Array.from(search.splitHomes('甲花园、乙花园（一期、二期）、丙花园一、二、三期')),
    ['甲花园', '乙花园（一期、二期）', '丙花园一、二、三期']);
});

test('真实快照中的香山里初中长名单拆成独立小区', () => {
  const school = context.NanshanDistrictData.schools.find(s => s.name === '南山外国语学校（集团）第二实验学校（初中部）');
  assert(school.homes.includes('香山里花园'));
  assert(school.homes.includes('东华大厦'));
  assert(!school.homes.some(home => home.includes('香山里花园') && home.includes('东华大厦')));
});

test('查询三期可补通用名称，但不跨到一、二期', () => {
  const homes = ['香山里花园', '香山里花园（一期）', '香山里花园（二期）', '香山里花园（三期）', '香山里花园（一、二期）'];
  const result = search.relatedHomes(['香山里花园（三期）'], homes);
  assert(result.includes('香山里花园'));
  assert(!result.includes('香山里花园（一期）'));
  assert(!result.includes('香山里花园（一、二期）'));
});

test('范围说明不成为关联扩展的中间节点', () => {
  const range = '范围包括以下小区：蔚蓝海岸、其他花园';
  const result = search.relatedHomes(['蔚蓝海岸'], ['蔚蓝海岸', range, '其他花园']);
  assert.deepEqual(Array.from(result), ['蔚蓝海岸']);
});

test('中文和数字分期能够关联', () => {
  const result = search.relatedHomes(['香山里花园（3期）'], ['香山里花园（三期）', '香山里花园（一期）']);
  assert(result.includes('香山里花园（三期）'));
  assert(!result.includes('香山里花园（一期）'));
});
