import { uid } from './categories.js';

export const numbering = {
  none: '无编号', dot: '1.  2.  3.', comma: '1、 2、 3、',
  circle: '① ② ③', custom: '自定义前后缀'
};
export const separators = { line: '每条换行', blank: '间隔一空行', custom: '自定义分隔符' };

export const blankTemplate = (name = '', id = uid()) => ({
  id, name, title: '', opening: '', row: '{序号}{链接}', closing: '',
  numbering: 'dot', prefix: '', suffix: ' ', separator: 'line', delimiter: ''
});
