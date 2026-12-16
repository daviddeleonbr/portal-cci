import { describe, expect, it } from 'vitest';
import { alternarLista, continuarLista } from './listaTexto';

describe('alternarLista', () => {
  it('campo vazio começa a lista com o cursor depois do marcador', () => {
    expect(alternarLista('', 0)).toEqual({ texto: '• ', ini: 2, fim: 2 });
  });
  it('só a linha do cursor', () => {
    expect(alternarLista('Vales:\nAlan 650', 10).texto).toBe('Vales:\n• Alan 650');
  });
  it('várias linhas selecionadas, sem marcar linha em branco nem duplicar "-" e "*"', () => {
    const t = 'Adiceu R$ 500\n- Alan R$ 650\n\n* Alex R$ 400';
    const r = alternarLista(t, 0, t.length);
    expect(r.texto).toBe('• Adiceu R$ 500\n• Alan R$ 650\n\n• Alex R$ 400');
    expect(alternarLista(r.texto, r.ini, r.fim).texto).toBe('Adiceu R$ 500\nAlan R$ 650\n\nAlex R$ 400');
  });
});

describe('continuarLista', () => {
  it('Enter num item começa o próximo', () => {
    expect(continuarLista('• Alan', '• Alan\n', 7)).toEqual({ texto: '• Alan\n• ', ini: 9, fim: 9 });
  });
  it('Enter no meio do item divide em dois', () => {
    expect(continuarLista('• Alan Alex', '• Alan\n Alex', 7).texto).toBe('• Alan\n•  Alex');
  });
  it('Enter num item vazio encerra a lista', () => {
    expect(continuarLista('• Alan\n• ', '• Alan\n• \n', 10)).toEqual({ texto: '• Alan\n', ini: 7, fim: 7 });
  });
  it('fora da lista, apagando ou colando: não mexe', () => {
    expect(continuarLista('Alan', 'Alan\n', 5)).toBeNull();
    expect(continuarLista('• Alan\n•', '• Alan\n', 7)).toBeNull();
    expect(continuarLista('', '• a\n• b\n', 8)).toBeNull();
  });
});
