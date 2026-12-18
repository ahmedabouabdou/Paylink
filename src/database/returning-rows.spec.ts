import { returningRows } from './returning-rows';

describe('returningRows', () => {
  it('unwraps the [rows, count] result of an UPDATE', () => {
    expect(returningRows([[{ id: 1 }], 1])).toEqual([{ id: 1 }]);
  });

  it('reports no rows when an UPDATE matched nothing', () => {
    expect(returningRows([[], 0])).toHaveLength(0);
  });

  it('leaves SELECT and INSERT results unchanged', () => {
    expect(returningRows([{ id: 1 }, { id: 2 }])).toEqual([
      { id: 1 },
      { id: 2 },
    ]);
    expect(returningRows(undefined)).toEqual([]);
  });
});
