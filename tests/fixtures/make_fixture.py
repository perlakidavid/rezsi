# Kitalált mintaadat, a valós követőfájlok SZERKEZETÉT utánozza. Futtatás: python tests/fixtures/make_fixture.py
import datetime as dt, pathlib
from openpyxl import Workbook
D = dt.datetime
wb = Workbook()
# 1. lap: évenkénti lap, blokkok egymás mellett, víz blokkban mérőszám
ws = wb.active; ws.title = '2026'
ws.append([' Áram (Minta)', 'Elszámolási időszak ', 'Szla sorszáma', 'Összeg', 'Befiztetés dátuma',
           'Víz (Példa)', 'Elszámolási időszak ', 'Szla sorszáma', 'Összeg', 'Befiztetés dátuma', 'Fogyasztás mérő gyári száma',
           'Szemét díj ', 'Összeg', 'Befiztetés dátuma', None, None, 'Építmény Adó ', 'Összeg', 'Befiztetés dátuma'])
ws.append([None, '2025.03.14-2026.03.13', 111111111111, 1000, D(2026, 4, 2), None, '2026.01.01-2026.03.31', '2026V0000001', 2000, D(2026, 4, 10), 'ZR-123',
           None, 500, D(2026, 2, 1), None, None, '2026 I félév', 30000, D(2026, 3, 15)])
ws.append([None, '2025.03.14-2026.03.13', 111111111112, 1100, None, None, '2026.04.01-06.30', '2026V0000002', 2100, D(2026, 7, 10), 'ZR123',
           None, None, None, None, None, '2026 II félév', 30000, None])
# 2. lap: más oszloprend, szolgáltatóváltás a blokk közepén, összevont befizetés-dátum
ws2 = wb.create_sheet('2024')
ws2.append([' Áram (Minta)', 'Szla kelte', 'Szla sorszáma', 'Összeg', 'Befiztetés dátuma', 'Tranzakciós azonosító'])
ws2.append([None, None, 222222222221, 150, D(2024, 7, 15), '1234567890.'])
ws2.append(['Áram (Másik)'])
ws2.append([None, D(2024, 7, 1), 333333333331, 160, D(2024, 9, 3), 9999])
ws2.append([None, D(2024, 7, 1), 333333333332, 170])
ws2.merge_cells('E4:E5')
# 3. lap: egylapos elrendezés, fejléc nélküli dátumoszlop, sorcímkék, megjegyzés a számlaszám helyén
ws3 = wb.create_sheet('REZSI')
ws3.append(['Villany', 'Szla sorszáma', 'időszak ', 'Összeg', None, 'Szemét', 'Szla sorszáma', 'időszak ', 'Összeg'])
ws3.append(['A1', 444444444441, '2026.01.05-2026.02.04', 3000, D(2026, 2, 20), None, 'Szerződéskor a helyszínen fizettem', None, 700])
ws3.append(['H tarifa', 444444444442, '2026.01.05-2026.02.04', 400, D(2026, 2, 20), None, 555555551, '2026.01.01-03.31', 700])
ws3.append(['elszámoló', 444444444443, '\n2026.02.05-2026.03.04', 3200, None])
for c in ('E2', 'E3'): ws3[c].number_format = 'yyyy.mm.dd'
ws4 = wb.create_sheet('ÓRA_ÁLLÁS'); ws4.append(['', 'kWh', 'Leolvasás']); ws4.append(['=A1', '=B1'])
out = pathlib.Path(__file__).with_name('minta-kovetofajl.xlsx')
wb.save(out); print('ok', out)
